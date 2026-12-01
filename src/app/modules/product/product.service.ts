import prisma from "../../lib/prisma";
import { AppError } from "../../errors/AppError";
import {
  createOne,
  deleteOne,
  getAll,
  getById,
  updateOne,
} from "../../services/base.service";
import {
  createSummary,
  getMonthToDateComparisonRanges,
} from "../../services/summary.service";
import {
  ProductUncheckedCreateInput,
  ProductUncheckedUpdateInput,
} from "../../generated/prisma/models";
import { Product, Prisma, $Enums } from "../../generated/prisma/client";
import { broadcastStockUpdate } from "../../config/socket";
import { deleteEntityImages, handleImageUpdate } from "../../utils/helper/imageUtils";

const productInclude = {
  category: true,
  colors: {
    include: {
      variants: {
        include: {
          size: true,
        },
      },
    },
  },
};

type ProductWithRelations = Prisma.ProductGetPayload<{
  include: typeof productInclude;
}>;

// ==================== STEP 1: BASE PRODUCT CONTAINER ====================

export const createProduct = async (
  payload: ProductUncheckedCreateInput,
): Promise<ProductWithRelations> => {
  if (payload.categoryId) {
    const categoryExists = await prisma.category.findUnique({
      where: { id: payload.categoryId },
    });
    if (!categoryExists) {
      throw new AppError("Category not found", 404);
    }
  }

  const product = await createOne<ProductWithRelations>(
    prisma.product,
    {
      name: payload.name,
      description: payload.description,
      categoryId: payload.categoryId,
      costPrice: payload.costPrice,
      sellingPrice: payload.sellingPrice,
    } as Partial<Product>,
    productInclude,
  );

  return product;
};

export const getProducts = async (query: Record<string, any>) => {
  const result = await getAll<ProductWithRelations>(
    prisma.product,
    query,
    ["name", "description"],
    productInclude,
  );

  return {
    data: result.data,
    meta: result.meta,
  };
};

export const getProductSummary = async () => {
  const ranges = getMonthToDateComparisonRanges();
  const [
    total,
    visible,
    totalVariants,
    outOfStockVariants,
    createdCurrent,
    createdPrevious,
  ] = await Promise.all([
    prisma.product.count(),
    prisma.product.count({ where: { isWebsiteVisible: true } }),
    prisma.productVariant.count(),
    prisma.productVariant.count({ where: { stockQty: { lte: 0 } } }),
    prisma.product.count({
      where: {
        createdAt: { gte: ranges.current.start, lt: ranges.current.end },
      },
    }),
    prisma.product.count({
      where: {
        createdAt: { gte: ranges.previous.start, lt: ranges.previous.end },
      },
    }),
  ]);

  return createSummary({
    total,
    visible,
    hidden: total - visible,
    variants: totalVariants,
    outOfStockVariants,
    created: { current: createdCurrent, previous: createdPrevious },
  });
};

export const getProductById = async (productId: string): Promise<ProductWithRelations> => {
  const product = await getById<ProductWithRelations>(prisma.product, productId, productInclude);
  return product;
};

export const updateProductById = async (
  productId: string,
  payload: ProductUncheckedUpdateInput,
): Promise<ProductWithRelations> => {
  const product = await updateOne<ProductWithRelations>(
    prisma.product,
    productId,
    {
      name: payload.name,
      description: payload.description,
      categoryId: payload.categoryId,
      costPrice: payload.costPrice,
      sellingPrice: payload.sellingPrice,
    } as Partial<Product>,
    productInclude,
  );

  return product;
};

export const deleteProductById = async (productId: string): Promise<ProductWithRelations> => {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    include: {
      category: true,
      colors: {
        include: {
          variants: {
            select: {
              id: true,
            },
          },
        },
      },
    },
  });

  if (!product) {
    throw new AppError("Product not found", 404);
  }

  const colorIds = product.colors.map((color) => color.id);
  const variantIds = product.colors.flatMap((color) =>
    color.variants.map((variant) => variant.id),
  );

  await Promise.all(
    product.colors.map((color) => deleteEntityImages(color, "images")),
  );

  const deletedProduct = await prisma.$transaction(async (tx) => {
    if (variantIds.length > 0) {
      const saleItems = await tx.saleItem.findMany({
        where: {
          variantId: {
            in: variantIds,
          },
        },
        select: {
          id: true,
        },
      });

      const saleItemIds = saleItems.map((item) => item.id);

      if (saleItemIds.length > 0) {
        await tx.refundItem.deleteMany({
          where: {
            saleItemId: {
              in: saleItemIds,
            },
          },
        });

        await tx.saleItem.deleteMany({
          where: {
            id: {
              in: saleItemIds,
            },
          },
        });
      }

      await tx.productVariant.deleteMany({
        where: {
          id: {
            in: variantIds,
          },
        },
      });
    }

    if (colorIds.length > 0) {
      await tx.productColor.deleteMany({
        where: {
          id: {
            in: colorIds,
          },
        },
      });
    }

    return tx.product.delete({
      where: { id: productId },
      include: productInclude,
    });
  });

  return deletedProduct;
};

// ==================== STEP 2: PRODUCT COLOR ====================

export const addProductColor = async (payload: {
  productId: string;
  colorName: string;
  colorHex?: string;
  images?: string[];
}) => {
  const product = await prisma.product.findUnique({
    where: { id: payload.productId },
  });

  if (!product) {
    throw new AppError("Product not found", 404);
  }

  const existingColor = await prisma.productColor.findUnique({
    where: {
      productId_colorName: {
        productId: payload.productId,
        colorName: payload.colorName,
      },
    },
  });

  if (existingColor) {
    throw new AppError(
      `Color "${payload.colorName}" already exists for this product`,
      400,
    );
  }

  const color = await prisma.productColor.create({
    data: {
      productId: payload.productId,
      colorName: payload.colorName,
      colorHex: payload.colorHex,
      images: payload.images ?? [],
    },
    include: {
      variants: true,
    },
  });

  return color;
};

export const updateProductColor = async (
  colorId: string,
  payload: {
    colorName?: string;
    colorHex?: string;
    images?: string[];
  },
) => {
  const existingColor = await prisma.productColor.findUnique({
    where: { id: colorId },
  });

  if (!existingColor) {
    throw new AppError("Product color not found", 404);
  }

  if (payload.colorName && payload.colorName !== existingColor.colorName) {
    const duplicate = await prisma.productColor.findUnique({
      where: {
        productId_colorName: {
          productId: existingColor.productId,
          colorName: payload.colorName,
        },
      },
    });

    if (duplicate) {
      throw new AppError(
        `Color "${payload.colorName}" already exists for this product`,
        400,
      );
    }
  }

  // Delete removed old images from Cloudinary
  await handleImageUpdate(existingColor, payload, "images");

  const color = await prisma.productColor.update({
    where: { id: colorId },
    data: {
      ...(payload.colorName && { colorName: payload.colorName }),
      ...(payload.colorHex !== undefined && { colorHex: payload.colorHex }),
      ...(payload.images !== undefined && { images: payload.images }),
    },
    include: {
      variants: true,
    },
  });

  return color;
};

export const deleteProductColor = async (colorId: string) => {
  const color = await prisma.productColor.findUnique({
    where: { id: colorId },
    include: {
      variants: {
        select: {
          id: true,
        },
      },
    },
  });

  if (!color) {
    throw new AppError("Product color not found", 404);
  }

  await deleteEntityImages(color, "images");

  const variantIds = color.variants.map((variant) => variant.id);

  await prisma.$transaction(async (tx) => {
    if (variantIds.length > 0) {
      const saleItems = await tx.saleItem.findMany({
        where: {
          variantId: {
            in: variantIds,
          },
        },
        select: {
          id: true,
        },
      });

      const saleItemIds = saleItems.map((item) => item.id);

      if (saleItemIds.length > 0) {
        await tx.refundItem.deleteMany({
          where: {
            saleItemId: {
              in: saleItemIds,
            },
          },
        });

        await tx.saleItem.deleteMany({
          where: {
            id: {
              in: saleItemIds,
            },
          },
        });
      }

      await tx.productVariant.deleteMany({
        where: {
          productColorId: colorId,
        },
      });
    }

    await tx.productColor.delete({
      where: { id: colorId },
    });
  });

  return { message: "Product color deleted successfully", colorId };
};

// ==================== STEP 3: PRODUCT VARIANT ====================

export const addProductVariant = async (payload: {
  productId?: string;
  colorId?: string;
  productColorId?: string;
  size: string;
  sku: string;
  stockQty?: number;
  costPriceOverride?: number;
  sellingPriceOverride?: number;
  qrCode?: string;
}) => {
  const targetColorId = payload.productColorId ?? payload.colorId;

  if (!targetColorId) {
    throw new AppError("Product Color ID (productColorId or colorId) is required", 400);
  }

  const productColor = await prisma.productColor.findUnique({
    where: { id: targetColorId },
    include: {
      product: true,
    },
  });

  if (!productColor) {
    throw new AppError("Product color not found", 404);
  }

  const size = await prisma.size.findUnique({
    where: { size: payload.size },
  });
  if (!size) {
    throw new AppError(`Size "${payload.size}" not found`, 404);
  }

  const existingVariant = await prisma.productVariant.findUnique({
    where: {
      productColorId_sizeId: {
        productColorId: targetColorId,
        sizeId: size.id,
      },
    },
  });

  if (existingVariant) {
    throw new AppError(
      `Variant size "${payload.size}" already exists for this color`,
      400,
    );
  }

  const existingSku = await prisma.productVariant.findUnique({
    where: { sku: payload.sku },
  });

  if (existingSku) {
    throw new AppError(`SKU "${payload.sku}" already exists`, 400);
  }

  if (payload.qrCode) {
    const existingQr = await prisma.productVariant.findUnique({
      where: { qrCode: payload.qrCode },
    });
    if (existingQr) {
      throw new AppError(`QR code "${payload.qrCode}" already exists`, 400);
    }
  }

  const stockQty = payload.stockQty ?? 0;

  const result = await prisma.$transaction(async (tx) => {
    const variant = await tx.productVariant.create({
      data: {
        productColorId: targetColorId,
        sizeId: size.id,
        sku: payload.sku,
        stockQty,
        costPriceOverride: payload.costPriceOverride,
        sellingPriceOverride: payload.sellingPriceOverride,
        ...(payload.qrCode && { qrCode: payload.qrCode }),
      },
      include: { size: true },
    });

    if (stockQty > 0) {
      await tx.stockMovement.create({
        data: {
          variantId: variant.id,
          type: $Enums.StockMovementType.PURCHASE_IN,
          quantity: stockQty,
          reason: "Initial stock on variant creation",
        },
      });
    }

    return variant;
  });

  if (stockQty > 0) {
    broadcastStockUpdate({
      variantId: result.id,
      productId: productColor.product?.id,
      productName: productColor.product?.name,
      colorName: productColor.colorName,
      size: result.size.size,
      stockQty: result.stockQty,
      movementType: "RETURN_IN",
      updatedAt: new Date(),
    });
  }

  return result;
};

export const updateProductVariant = async (
  variantId: string,
  payload: {
    size?: string;
    sku?: string;
    stockQty?: number;
    costPriceOverride?: number;
    sellingPriceOverride?: number;
    qrCode?: string;
  },
) => {
  const existingVariant = await prisma.productVariant.findUnique({
    where: { id: variantId },
    include: {
      size: true,
      productColor: {
        include: {
          product: true,
        },
      },
    },
  });

  if (!existingVariant) {
    throw new AppError("Product variant not found", 404);
  }

  if (payload.sku && payload.sku !== existingVariant.sku) {
    const duplicateSku = await prisma.productVariant.findUnique({
      where: { sku: payload.sku },
    });
    if (duplicateSku) {
      throw new AppError(`SKU "${payload.sku}" already exists`, 400);
    }
  }

  const newSize = payload.size
    ? await prisma.size.findUnique({ where: { size: payload.size } })
    : null;
  if (payload.size && !newSize) {
    throw new AppError(`Size "${payload.size}" not found`, 404);
  }

  if (newSize && newSize.id !== existingVariant.sizeId) {
    const duplicateVariant = await prisma.productVariant.findUnique({
      where: {
        productColorId_sizeId: {
          productColorId: existingVariant.productColorId,
          sizeId: newSize.id,
        },
      },
    });
    if (duplicateVariant) {
      throw new AppError(
        `Variant size "${payload.size}" already exists for this color`,
        400,
      );
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (
      payload.stockQty !== undefined &&
      payload.stockQty !== existingVariant.stockQty
    ) {
      const stockClaim = await tx.productVariant.updateMany({
        where: { id: variantId, stockQty: existingVariant.stockQty },
        data: { stockQty: payload.stockQty },
      });
      if (stockClaim.count === 0) {
        throw new AppError("Stock changed during this update. Reload and try again.", 409);
      }
    }

    const updatedVariant = await tx.productVariant.update({
      where: { id: variantId },
      data: {
        ...(newSize && { sizeId: newSize.id }),
        ...(payload.sku && { sku: payload.sku }),
        ...(payload.costPriceOverride !== undefined && { costPriceOverride: payload.costPriceOverride }),
        ...(payload.sellingPriceOverride !== undefined && { sellingPriceOverride: payload.sellingPriceOverride }),
        ...(payload.qrCode && { qrCode: payload.qrCode }),
      },
      include: { size: true },
    });

    if (
      payload.stockQty !== undefined &&
      payload.stockQty !== existingVariant.stockQty
    ) {
      const diff = payload.stockQty - existingVariant.stockQty;
      await tx.stockMovement.create({
        data: {
          variantId: updatedVariant.id,
          type: diff > 0 ? $Enums.StockMovementType.PURCHASE_IN : $Enums.StockMovementType.ADJUSTMENT,
          quantity: Math.abs(diff),
          reason: diff > 0 ? "Stock manual update increase" : "Stock manual update decrease",
        },
      });
    }

    return updatedVariant;
  });

  if (
    payload.stockQty !== undefined &&
    payload.stockQty !== existingVariant.stockQty
  ) {
    broadcastStockUpdate({
      variantId: updated.id,
      productId: existingVariant.productColor?.product?.id,
      productName: existingVariant.productColor?.product?.name,
      colorName: existingVariant.productColor?.colorName,
      size: updated.size.size,
      stockQty: updated.stockQty,
      movementType: payload.stockQty > existingVariant.stockQty ? "RETURN_IN" : "SALE_OUT",
      updatedAt: new Date(),
    });
  }

  return updated;
};

export const deleteProductVariant = async (variantId: string) => {
  const variant = await prisma.productVariant.findUnique({
    where: { id: variantId },
  });

  if (!variant) {
    throw new AppError("Product variant not found", 404);
  }

  await prisma.productVariant.delete({
    where: { id: variantId },
  });

  return { message: "Product variant deleted successfully", variantId };
};
