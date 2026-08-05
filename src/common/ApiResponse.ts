import type { Response } from "express";

export class ApiResponse {
  static success(res: Response, { data, message = "Success" }: { data?: unknown; message?: string } = {}) {
    return res.status(200).json({ success: true, message, data });
  }
  static created(res: Response, { data, message = "Created" }: { data?: unknown; message?: string } = {}) {
    return res.status(201).json({ success: true, message, data });
  }
  static badRequest(res: Response, message = "Bad request") {
    return res.status(400).json({ success: false, message });
  }
  static unauthorized(res: Response, message = "Authentication required") {
    return res.status(401).json({ success: false, message });
  }
  static forbidden(res: Response, message = "Insufficient permissions") {
    return res.status(403).json({ success: false, message });
  }
  static notFound(res: Response, message = "Not found") {
    return res.status(404).json({ success: false, message });
  }
  static conflict(res: Response, message = "Conflict", errors?: Record<string, string[]>) {
    return res.status(409).json({ success: false, message, errors });
  }
  static validationError(res: Response, errors: Record<string, string[]>) {
    return res.status(422).json({ success: false, message: "Validation failed", errors });
  }
  static serverError(res: Response, message = "Internal error") {
    return res.status(500).json({ success: false, message });
  }
}
