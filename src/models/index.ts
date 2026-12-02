import { AppModule } from "./module.js";
import { Branch } from "./branch.js";
import { CustomerAccount } from "./customer-account.js";
import { AppEvent } from "./event.js";
import { EventTicketDesign } from "./event-ticket-design.js";
import { initAssociations } from "./init-associations.js";
import { MessageOutbox } from "./message-outbox.js";
import { Organization } from "./organization.js";
import { OrganizationChechePayCredential } from "./organization-cheche-pay-credential.js";
import { OrganizationWebsiteKey } from "./organization-website-key.js";
import { OrganizerApplication } from "./organizer-application.js";
import { OrganizerDocument } from "./organizer-document.js";
import { Person } from "./person.js";
import { Registration } from "./registration.js";
import { RegistrationFormDefault } from "./registration-form-default.js";
import { Role } from "./role.js";
import { RoleModuleAccess } from "./role-module-access.js";
import { RoleTemplate } from "./role-template.js";
import { RoleTemplateModuleAccess } from "./role-template-module-access.js";
import { SavedRegistrationForm } from "./saved-registration-form.js";
import { StoredFile } from "./stored-file.js";
import { SubmissionKey } from "./submission-key.js";
import { TicketAdmission } from "./ticket-admission.js";
import { TicketBatch } from "./ticket-batch.js";
import { TicketBatchReturn } from "./ticket-batch-return.js";
import { OrderPayment } from "./order-payment.js";
import { PaymentCase } from "./payment-case.js";
import { TicketOrder } from "./ticket-order.js";
import { TicketType } from "./ticket-type.js";
import { TicketTypePriceWindow } from "./ticket-type-price-window.js";
import { UserModuleAccess } from "./user-module-access.js";
import { UserRole } from "./user-role.js";
import { Venue } from "./venue.js";
import { VenueLocation } from "./venue-location.js";

initAssociations({
  Organization,
  Branch,
  AppModule,
  Role,
  RoleModuleAccess,
  RoleTemplate,
  RoleTemplateModuleAccess,
  UserRole,
  UserModuleAccess,
  CustomerAccount,
  Venue,
  StoredFile,
  AppEvent,
  TicketType,
  Person,
  Registration,
  MessageOutbox,
  SubmissionKey,
  TicketOrder,
  OrderPayment,
  TicketAdmission,
  PaymentCase,
  TicketBatch,
  TicketBatchReturn,
});

export {
  AppEvent,
  AppModule,
  Branch,
  CustomerAccount,
  EventTicketDesign,
  MessageOutbox,
  OrderPayment,
  Organization,
  OrganizationChechePayCredential,
  OrganizationWebsiteKey,
  OrganizerApplication,
  OrganizerDocument,
  PaymentCase,
  Person,
  Registration,
  RegistrationFormDefault,
  Role,
  RoleModuleAccess,
  RoleTemplate,
  RoleTemplateModuleAccess,
  SavedRegistrationForm,
  StoredFile,
  SubmissionKey,
  TicketAdmission,
  TicketBatch,
  TicketBatchReturn,
  TicketOrder,
  TicketType,
  TicketTypePriceWindow,
  UserModuleAccess,
  UserRole,
  Venue,
  VenueLocation,
};
