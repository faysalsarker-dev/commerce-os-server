import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import { config } from "../../config";
import prisma from "../../lib/prisma";
import { AppError } from "../../errors/AppError";
import {
  generateAccessToken,
  generateRefreshToken,
} from "../../utils/auth/jwt";
import { redisClient } from "../../config/redis";
import {
  createOne,
  getAll,
  updateOne,
} from "../../services/base.service";
import { $Enums, Customer } from "../../generated/prisma/client";
import { CustomerCreateInput } from "../../generated/prisma/models";
import { encrypt } from "../../utils/crypto";
import { sendEmail } from "../../lib/nodemailer";

const CUSTOMER_OTP_TTL_SECONDS = 5 * 60;
const CUSTOMER_PASSWORD_RESET_OTP_TTL_SECONDS = 10 * 60;
const getCustomerOtpCacheKey = (customerId: string) =>
  `customer:otp:${customerId}`;
const getCustomerPasswordResetOtpCacheKey = (customerId: string) =>
  `customer:password-reset-otp:${customerId}`;

export const createCustomer = async (
  payload: CustomerCreateInput,
): Promise<Customer> => {
  if (!payload.name) {
    throw new AppError("Customer name is required", 400);
  }

  if (payload.phone) {
    const existing = await prisma.customer.findUnique({
      where: { phone: payload.phone },
    });
    if (existing) {
      throw new AppError("Customer with this phone number already exists", 409);
    }
  }

  if (payload.email) {
    const existing = await prisma.customer.findUnique({
      where: { email: payload.email },
    });
    if (existing) {
      throw new AppError("Customer with this email already exists", 409);
    }
  }

  const customer = await createOne<Customer>(prisma.customer, {
    name: payload.name,
    phone: payload.phone || null,
    email: payload.email || null,
    isMember: payload.isMember ?? false,
  } as Partial<Customer>);

  return customer;
};

export const getCustomers = async (query: Record<string, any>) => {
  const result = await getAll<Customer>(prisma.customer, query, [
    "name",
    "phone",
    "email",
  ]);

  return {
    data: result.data,
    meta: result.meta,
  };
};

export const getCustomerById = async (id: string) => {
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      sales: {
        include: {
          items: true,
          payments: true,
          soldBy: {
            select: { id: true, name: true, email: true },
          },
          refunds: {
            include: {
              items: { include: { saleItem: true } },
              payments: true,
              processedBy: {
                select: { id: true, name: true, email: true },
              },
            },
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!customer) {
    throw new AppError("Customer not found", 404);
  }

  const totalRefunded = customer.sales.reduce(
    (total, sale) =>
      total +
      sale.refunds.reduce(
        (saleTotal, refund) => saleTotal + Number(refund.amount),
        0,
      ),
    0,
  );
  const totalSpent = customer.sales.reduce(
    (total, sale) => total + Number(sale.total),
    0,
  );
  const totalDue = customer.sales.reduce(
    (total, sale) => total + Number(sale.dueAmount),
    0,
  );

  return {
    ...customer,
    totalOrders: customer.sales.length,
    totalSpent,
    totalDue,
    totalRefunded,
    netSpent: totalSpent - totalRefunded,
    lastPurchaseAt: customer.sales[0]?.createdAt ?? null,
  };
};

type CustomerLookup = {
  id: string;
  name: string;
  phone: string | null;
  totalDue: number;
  totalOrders: number;
  totalSpent: number;
  isMember: boolean;
};

export const getCustomerByPhone = async (
  phone: string,
): Promise<CustomerLookup | null> => {
  const customer = await prisma.customer.findUnique({
    where: { phone },
    select: {
      id: true,
      name: true,
      phone: true,
      totalDue: true,
      totalOrders: true,
      totalSpent: true,
      isMember: true,
    },
  });

  if (!customer) return null;

  return {
    ...customer,
    totalDue: customer.totalDue.toNumber(),
    totalSpent: customer.totalSpent.toNumber(),
    totalOrders: customer.totalOrders,
    isMember: customer.isMember,
  };
};

export const updateCustomerById = async (
  id: string,
  payload: Pick<Partial<Customer>, "name" | "phone" | "email" | "isMember">,
): Promise<Customer> => {
  const existing = await prisma.customer.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError("Customer not found", 404);
  }

  if (payload.phone && payload.phone !== existing.phone) {
    const phoneOwner = await prisma.customer.findUnique({
      where: { phone: payload.phone },
    });
    if (phoneOwner) {
      throw new AppError("Phone number is already in use by another customer", 409);
    }
  }

  if (payload.email && payload.email !== existing.email) {
    const emailOwner = await prisma.customer.findUnique({
      where: { email: payload.email },
    });
    if (emailOwner) {
      throw new AppError("Email is already in use by another customer", 409);
    }
  }

  const updatedCustomer = await updateOne<Customer>(prisma.customer, id, {
    ...(payload.name && { name: payload.name }),
    ...(payload.phone !== undefined && { phone: payload.phone }),
    ...(payload.email !== undefined && { email: payload.email }),
    ...(payload.isMember !== undefined && { isMember: payload.isMember }),
  } as Partial<Customer>);

  return updatedCustomer;
};

export type CustomerPaymentPayload = {
  saleId: string;
  amount: number;
  method: $Enums.PaymentMethod;
  reference?: string;
  notes?: string;
};

export const recordCustomerPayment = async (
  customerId: string,
  payload: CustomerPaymentPayload,
  receivedById: string,
) => {
  const amount = Math.round(payload.amount * 100) / 100;
  if (amount <= 0) {
    throw new AppError("Payment amount must be greater than 0.", 400);
  }

  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.findUnique({
      where: { id: customerId },
      select: { id: true },
    });
    if (!customer) {
      throw new AppError("Customer not found", 404);
    }

    const sale = await tx.sale.findFirst({
      where: { id: payload.saleId, customerId },
      select: { id: true },
    });
    if (!sale) {
      throw new AppError("Sale not found for this customer.", 404);
    }

    const updateResult = await tx.sale.updateMany({
      where: {
        id: sale.id,
        customerId,
        dueAmount: { equals: amount },
        status: {
          notIn: [$Enums.SaleStatus.CANCELLED, $Enums.SaleStatus.RETURNED],
        },
      },
      data: {
        paidAmount: { increment: amount },
        dueAmount: { decrement: amount },
      },
    });

    if (updateResult.count === 0) {
      throw new AppError(
        "Payment amount must equal the full outstanding balance; partial payments are not supported.",
        400,
      );
    }

    const updatedSale = await tx.sale.findUnique({
      where: { id: sale.id },
    });
    if (!updatedSale) {
      throw new AppError("Sale not found", 404);
    }

    const payment = await tx.payment.create({
      data: {
        saleId: sale.id,
        method: payload.method,
        amount,
        reference: payload.reference?.trim() || null,
        notes: payload.notes?.trim() || null,
        receivedById,
      },
    });

    const updatedSaleWithStatus = await tx.sale.update({
      where: { id: sale.id },
      data: {
        paymentStatus:
          updatedSale.status === $Enums.SaleStatus.PARTIALLY_RETURNED
            ? $Enums.PaymentStatus.PARTIALLY_REFUNDED
            : Number(updatedSale.dueAmount) === 0
              ? $Enums.PaymentStatus.PAID
              : $Enums.PaymentStatus.PARTIAL,
      },
    });

    const updatedCustomer = await tx.customer.update({
      where: { id: customerId },
      data: { totalDue: { decrement: amount } },
      select: { id: true, totalDue: true },
    });

    return {
      payment,
      sale: updatedSaleWithStatus,
      customer: {
        ...updatedCustomer,
        totalDue: Number(updatedCustomer.totalDue),
      },
    };
  });
};

export const deleteCustomerById = async (id: string): Promise<Customer> => {
  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.findUnique({ where: { id } });
    if (!customer) {
      throw new AppError("Customer not found", 404);
    }

    const salesCount = await tx.sale.count({ where: { customerId: id } });
    if (salesCount > 0) {
      throw new AppError(
        "Cannot delete a customer with sales history. Keep the customer record to preserve purchase and refund history.",
        409,
      );
    }

    return tx.customer.delete({ where: { id } });
  });
};
export const registerCustomer = async (payload: {
  name: string;
  phone?: string;
  email?: string;
  password: string;
}) => {
  if (!payload.name.trim()) {
    throw new AppError("Customer name is required", 400);
  }
  if (!payload.phone && !payload.email) {
    throw new AppError("A phone number or email address is required", 400);
  }

  const identifiers = [
    ...(payload.phone ? [{ phone: payload.phone }] : []),
    ...(payload.email ? [{ email: payload.email }] : []),
  ];
  const existing = await prisma.customer.findFirst({
    where: { OR: identifiers },
    select: { id: true },
  });
  if (existing) throw new AppError("Customer already exists", 409);

  const password = await bcrypt.hash(
    payload.password,
    config.bcrypt.saltRounds,
  );
  return prisma.customer.create({
    data: {
      name: payload.name,
      phone: payload.phone || null,
      email: payload.email || null,
      account: { create: { password } },
    },
    include: {
      account: {
        select: {
          phoneVerified: true,
          emailVerified: true,
          isActive: true,
        },
      },
    },
  });
};

export const sendOtp = async (phone: string) => {
  const customer = await prisma.customer.findUnique({
    where: { phone },
    include: {
      account: { select: { isActive: true } },
    },
  });
  if (!customer) throw new AppError("Customer not found", 404);
  if (!customer.account) {
    throw new AppError("Customer account not found", 404);
  }
  if (!customer.account.isActive) {
    throw new AppError("Customer account is inactive", 403);
  }
  const otp = randomInt(100000, 1000000).toString();

  await prisma.customerAccount.update({
    where: { customerId: customer.id },
    data: {
      otp: encrypt({ otp }),
      otpExpiresAt: new Date(Date.now() + CUSTOMER_OTP_TTL_SECONDS * 1000),
    },
  });
  await redisClient.set(getCustomerOtpCacheKey(customer.id), otp, {
    EX: CUSTOMER_OTP_TTL_SECONDS,
  });
  return { otp };
};

export const verifyOtp = async (phone: string, otp: string) => {
  const customer = await prisma.customer.findUnique({
    where: { phone },
    include: {
      account: {
        select: {
          phoneVerified: true,
          emailVerified: true,
          isActive: true,
          otp: true,
          otpExpiresAt: true,
        },
      },
    },
  });
  if (!customer) throw new AppError("Customer not found", 404);
  if (!otp) throw new AppError("OTP not found", 400);
  if (!customer.account) {
    throw new AppError("Customer account not found", 404);
  }
  if (!customer.account.isActive) {
    throw new AppError("Customer account is inactive", 403);
  }
  if (
    !customer.account.otp ||
    !customer.account.otpExpiresAt ||
    customer.account.otpExpiresAt <= new Date()
  ) {
    throw new AppError("OTP not sent or expired", 400);
  }

  const cachedOtp = await redisClient.get(getCustomerOtpCacheKey(customer.id));
  if (!cachedOtp) throw new AppError("OTP not sent or expired", 400);
  if (cachedOtp !== otp) throw new AppError("Invalid OTP", 400);

  const account = await prisma.customerAccount.update({
    where: { customerId: customer.id },
    data: { phoneVerified: true, otp: null, otpExpiresAt: null },
    select: {
      phoneVerified: true,
      emailVerified: true,
      isActive: true,
    },
  });
  await redisClient.del(getCustomerOtpCacheKey(customer.id));
  return {
    id: customer.id,
    name: customer.name,
    phone: customer.phone,
    email: customer.email,
    account,
  };
};

export const loginCustomer = async (phone: string) => {
  const customer = await prisma.customer.findUnique({
    where: { phone },
    include: {
      account: {
        select: {
          phoneVerified: true,
          emailVerified: true,
          isActive: true,
        },
      },
    },
  });
  if (!customer) throw new AppError("Customer not found", 404);
  if (!customer.account) {
    throw new AppError("Customer account not found", 404);
  }
  if (!customer.account.isActive) {
    throw new AppError("Customer account is inactive", 403);
  }
  if (!customer.account.phoneVerified) {
    throw new AppError("Customer phone number is not verified", 403);
  }
  const tokens = {
    accessToken: generateAccessToken({ id: customer.id, role: "CUSTOMER" }),
    refreshToken: generateRefreshToken({ id: customer.id, role: "CUSTOMER" }),
  };
  return { customer, tokens };
};

export const getCustomerMe = async (id: string) => {
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      account: {
        select: {
          phoneVerified: true,
          emailVerified: true,
          isActive: true,
          favorite: {
            select: {
              id: true,
              name: true,
              description: true,
              sellingPrice: true,
              isWebsiteVisible: true,
            },
          },
          cartItems: {
            select: {
              id: true,
              name: true,
              description: true,
              sellingPrice: true,
              isWebsiteVisible: true,
            },
          },
        },
      },
    },
  });
  if (!customer) throw new AppError("Customer not found", 404);
  return customer;
};

export const forgotCustomerPassword = async (identifier: string) => {
  const isEmail = identifier.includes("@");
  const customer = isEmail
    ? await prisma.customer.findFirst({
        where: {
          email: {
            equals: identifier,
            mode: "insensitive",
          },
        },
        select: {
          id: true,
          email: true,
          account: { select: { customerId: true, isActive: true } },
        },
      })
    : await prisma.customer.findUnique({
        where: { phone: identifier },
        select: {
          id: true,
          email: true,
          account: { select: { customerId: true, isActive: true } },
        },
      });

  if (!customer) throw new AppError("Customer not found", 404);
  if (!customer.account) throw new AppError("Customer account not found", 404);
  if (!customer.account.isActive) {
    throw new AppError("Customer account is inactive", 403);
  }
  if (!customer.email) {
    throw new AppError(
      "No email address is associated with this customer account",
      400,
    );
  }

  const otp = randomInt(100000, 1000000).toString();
  const cacheKey = getCustomerPasswordResetOtpCacheKey(customer.id);
  await redisClient.set(cacheKey, otp, {
    EX: CUSTOMER_PASSWORD_RESET_OTP_TTL_SECONDS,
  });

  try {
    const result = await sendEmail({
      to: customer.email,
      subject: "Your password reset code",
      text: `Your password reset code is ${otp}. It expires in 10 minutes. If you did not request this, you can ignore this email.`,
      html: `<p>Your password reset code is <strong>${otp}</strong>.</p><p>It expires in 10 minutes. If you did not request this, you can ignore this email.</p>`,
    });
    const acceptedRecipients = result.accepted.map((recipient) =>
      String(recipient).toLowerCase(),
    );
    if (!acceptedRecipients.includes(customer.email.toLowerCase())) {
      throw new AppError("Password reset email could not be delivered", 502);
    }
  } catch (error) {
    await redisClient.del(cacheKey);
    throw error;
  }
};

export const resetCustomerPassword = async (
  identifier: string,
  otp: string,
  newPassword: string,
) => {
  const isEmail = identifier.includes("@");
  const customer = isEmail
    ? await prisma.customer.findFirst({
        where: {
          email: { equals: identifier, mode: "insensitive" },
        },
        select: {
          id: true,
          account: { select: { customerId: true, isActive: true } },
        },
      })
    : await prisma.customer.findUnique({
        where: { phone: identifier },
        select: {
          id: true,
          account: { select: { customerId: true, isActive: true } },
        },
      });
  if (!customer) throw new AppError("Customer not found", 404);
  if (!customer.account) throw new AppError("Customer account not found", 404);
  if (!customer.account.isActive) {
    throw new AppError("Customer account is inactive", 403);
  }

  const cacheKey = getCustomerPasswordResetOtpCacheKey(customer.id);
  const cachedOtp = await redisClient.get(cacheKey);
  if (!cachedOtp) throw new AppError("OTP not sent or expired", 400);
  if (cachedOtp !== otp) throw new AppError("Invalid OTP", 400);

  const password = await bcrypt.hash(
    newPassword,
    config.bcrypt.saltRounds,
  );
  await prisma.customerAccount.update({
    where: { customerId: customer.id },
    data: { password, emailVerified: true },
  });
  await redisClient.del(cacheKey);
};
