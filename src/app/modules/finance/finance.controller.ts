import { Request, Response } from "express";
import catchAsync from "../../common/catchAsync";
import sendResponse from "../../common/sendResponse";
import { HttpStatus } from "../../utils/network/httpStatus";
import * as FinanceService from "./finance.service";

export const getFinanceReport = catchAsync(
  async (req: Request, res: Response) => {
    const report = await FinanceService.getFinanceReport(req.query);

    sendResponse(res, {
      statusCode: HttpStatus.OK,
      success: true,
      message: "Finance report fetched successfully",
      data: report,
    });
  },
);

export const getFinanceSalesByChannel = catchAsync(
  async (req: Request, res: Response) => {
    const data = await FinanceService.getFinanceSalesByChannel(req.query);

    sendResponse(res, {
      statusCode: HttpStatus.OK,
      success: true,
      message: "Sales by channel fetched successfully",
      data,
    });
  },
);

export const getFinanceSalesDisposition = catchAsync(
  async (req: Request, res: Response) => {
    const data = await FinanceService.getFinanceSalesDisposition(req.query);

    sendResponse(res, {
      statusCode: HttpStatus.OK,
      success: true,
      message: "Sales disposition fetched successfully",
      data,
    });
  },
);

export const getFinanceCollectionSummary = catchAsync(
  async (req: Request, res: Response) => {
    const data = await FinanceService.getFinanceCollectionSummary(req.query);

    sendResponse(res, {
      statusCode: HttpStatus.OK,
      success: true,
      message: "Collection summary fetched successfully",
      data,
    });
  },
);

export const getFinanceProfitability = catchAsync(
  async (req: Request, res: Response) => {
    const data = await FinanceService.getFinanceProfitability(req.query);

    sendResponse(res, {
      statusCode: HttpStatus.OK,
      success: true,
      message: "Profitability report fetched successfully",
      data,
    });
  },
);

export const getFinanceCategoryRanking = catchAsync(
  async (req: Request, res: Response) => {
    const data = await FinanceService.getFinanceCategoryRanking(req.query);

    sendResponse(res, {
      statusCode: HttpStatus.OK,
      success: true,
      message: "Category ranking fetched successfully",
      data,
    });
  },
);

export const getFinanceStaffRanking = catchAsync(
  async (req: Request, res: Response) => {
    const data = await FinanceService.getFinanceStaffRanking(req.query);

    sendResponse(res, {
      statusCode: HttpStatus.OK,
      success: true,
      message: "Staff ranking fetched successfully",
      data,
    });
  },
);

export const getFinanceCustomerRanking = catchAsync(
  async (req: Request, res: Response) => {
    const data = await FinanceService.getFinanceCustomerRanking(req.query);

    sendResponse(res, {
      statusCode: HttpStatus.OK,
      success: true,
      message: "Customer ranking fetched successfully",
      data,
    });
  },
);

export const getFinanceInventoryHealth = catchAsync(
  async (req: Request, res: Response) => {
    const data = await FinanceService.getFinanceInventoryHealth(req.query);

    sendResponse(res, {
      statusCode: HttpStatus.OK,
      success: true,
      message: "Inventory health report fetched successfully",
      data,
    });
  },
);

export const getFinanceOrderOperations = catchAsync(
  async (req: Request, res: Response) => {
    const data = await FinanceService.getFinanceOrderOperations(req.query);

    sendResponse(res, {
      statusCode: HttpStatus.OK,
      success: true,
      message: "Order operations report fetched successfully",
      data,
    });
  },
);

export const getFinanceExpenseMonitoring = catchAsync(
  async (req: Request, res: Response) => {
    const data = await FinanceService.getFinanceExpenseMonitoring(req.query);

    sendResponse(res, {
      statusCode: HttpStatus.OK,
      success: true,
      message: "Expense monitoring report fetched successfully",
      data,
    });
  },
);
