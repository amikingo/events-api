import type { Request, Response } from "express";
import { getValidated } from "../middleware/validate.js";
import { receiptService } from "../services/receipt.service.js";
import { sendSuccess } from "../utils/http.js";
import { getPublicReceiptRequest } from "../validators/receipt.js";

/** The receipt link in the order SMS: the key in X-Receipt-Key (a wrong one is 404). */
async function getPublicReceipt(req: Request, res: Response): Promise<void> {
  const { params, headers } = getValidated(req, getPublicReceiptRequest);
  sendSuccess(res, 200, await receiptService.getReceipt(params.reference, headers["x-receipt-key"]), "Receipt retrieved");
}

export const receiptController = { getPublicReceipt };
