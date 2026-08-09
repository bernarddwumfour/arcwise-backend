import "express";

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; isStaff: boolean; isAdmin: boolean; isGuest: boolean };
    }
  }
}
