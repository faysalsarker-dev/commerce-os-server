import { Request, Response } from "express";
import catchAsync from "../../common/catchAsync";
import sendResponse from "../../common/sendResponse";
import { HttpStatus } from "../../utils/network/httpStatus";
import * as CustomerService from "./customer.service";

export const createCustomer = catchAsync(async (req: Request, res: Response) => {
  const customer = await CustomerService.createCustomer(req.body);

  sendResponse(res, {
    statusCode: HttpStatus.CREATED,
    success: true,
    message: "Customer created successfully",
    data: customer,
  });
});

export const getCustomers = catchAsync(async (req: Request, res: Response) => {
  const result = await CustomerService.getCustomers(req.query);

  sendResponse(res, {
    statusCode: HttpStatus.OK,
    success: true,
    message: "Customers fetched successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const getCustomer = catchAsync(async (req: Request, res: Response) => {
  const customer = await CustomerService.getCustomerById(req.params.id as string);

  sendResponse(res, {
    statusCode: HttpStatus.OK,
    success: true,
    message: "Customer details fetched successfully",
    data: customer,
  });
});

export const getCustomerByPhone = catchAsync(async (req: Request, res: Response) => {
  const customer = await CustomerService.getCustomerByPhone(
    req.params.phone as string,
  );

  sendResponse(res, {
    statusCode: HttpStatus.OK,
    success: true,
    message: customer ? "Customer found successfully" : "Customer not found",
    data: customer,
  });
});

export const updateCustomer = catchAsync(async (req: Request, res: Response) => {
  const customer = await CustomerService.updateCustomerById(
    req.params.id as string,
    req.body,
  );

  sendResponse(res, {
    statusCode: HttpStatus.OK,
    success: true,
    message: "Customer updated successfully",
    data: customer,
  });
});

export const recordCustomerPayment = catchAsync(
  async (req: Request, res: Response) => {
    const result = await CustomerService.recordCustomerPayment(
      req.params.id as string,
      req.body,
      req.user.id,
    );

    sendResponse(res, {
      statusCode: HttpStatus.CREATED,
      success: true,
      message: "Customer payment recorded successfully",
      data: result,
    });
  },
);

export const registerCustomer = catchAsync(async (req, res) => {
  const c = await CustomerService.registerCustomer(req.body);
  sendResponse(res, { statusCode: HttpStatus.CREATED, success: true, message: "Registered", data: c });
});
export const sendOtp = catchAsync(async (req, res) => {
  const r = await CustomerService.sendOtp(req.body.phone);
  sendResponse(res, { statusCode: HttpStatus.OK, success: true, message: "OTP sent", data: r });
});
export const verifyOtp = catchAsync(async (req, res) => {
  const c = await CustomerService.verifyOtp(req.body.phone, req.body.otp);
  sendResponse(res, { statusCode: HttpStatus.OK, success: true, message: "Verified", data: c });
});
export const loginCustomer = catchAsync(async (req, res) => {
  const r = await CustomerService.loginCustomer(req.body.phone);
  sendResponse(res, { statusCode: HttpStatus.OK, success: true, message: "Logged in", data: r });
});

export const forgotPassword = catchAsync(async (req, res) => {
  await CustomerService.forgotCustomerPassword(req.body.identifier);
  sendResponse(res, {
    statusCode: HttpStatus.OK,
    success: true,
    message: "Password reset OTP sent to the account email",
    data: null,
  });
});

export const resetPassword = catchAsync(async (req, res) => {
  await CustomerService.resetCustomerPassword(
    req.body.identifier,
    req.body.otp,
    req.body.newPassword,
  );
  sendResponse(res, {
    statusCode: HttpStatus.OK,
    success: true,
    message: "Password reset successfully",
    data: null,
  });
});



export const getCustomerMe = catchAsync(async (req, res) => {
  const c = await CustomerService.getCustomerMe(req.user.id);
  sendResponse(res, { statusCode: HttpStatus.OK, success: true, message: "Me", data: c });
});

export const deleteCustomer = catchAsync(async (req: Request, res: Response) => {
  const customer = await CustomerService.deleteCustomerById(
    req.params.id as string,
  );

  sendResponse(res, {
    statusCode: HttpStatus.OK,
    success: true,
    message: "Customer deleted successfully",
    data: customer,
  });
});
