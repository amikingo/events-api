import type { Request } from "express";
import { AuthenticationRequiredError } from "../errors/app-errors.js";
import type { CustomerAuthContext, StaffAuthContext, WebsiteAuthContext } from "../middleware/authentication.js";

/** The trusted staff identity. Throws (401) if the route forgot requireStaffAuthentication. */
export function getStaffAuth(req: Request): StaffAuthContext {
  if (req.auth?.kind !== "staff") throw new AuthenticationRequiredError("Staff authentication is required");
  return req.auth;
}

/** The signed-in guest (Phase 6). Throws (401) if the route forgot requireCustomerAuthentication. */
export function getCustomerAuth(req: Request): CustomerAuthContext {
  if (req.auth?.kind !== "customer") throw new AuthenticationRequiredError("Sign in to your Cheche account first");
  return req.auth;
}

/** The guest on a public route with optionalCustomerAuthentication: null when nobody is signed in. */
export function getOptionalCustomerAuth(req: Request): CustomerAuthContext | null {
  return req.auth?.kind === "customer" ? req.auth : null;
}

/** The website signed in with an organizer's key. Throws (401) if the route forgot requireWebsiteKeyAuthentication. */
export function getWebsiteAuth(req: Request): WebsiteAuthContext {
  if (req.auth?.kind !== "website") throw new AuthenticationRequiredError("A website key is required");
  return req.auth;
}

/** Audit actor for created_by / updated_by. */
export function getActorId(req: Request): string | null {
  return req.auth && req.auth.kind !== "website" ? req.auth.userId : null;
}
