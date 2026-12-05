import type {
  AssignCourierRequest, Courier, CourierDelivery, CourierStatusRequest, CreateCourierRequest, CreateCourierResponse, CustomerNotification, DeliveryTracking,
} from "@velora/contracts";
import { apiRequest, jsonBody } from "./apiClient";

type OperationsRole = "ADMIN" | "STORE_MANAGER";
const prefix = (role: OperationsRole) => (role === "ADMIN" ? "admin" : "manager");

/** Módulo B · envíos y repartidor. */
export const deliveryApi = {
  couriers: (role: OperationsRole, companyId: string) => apiRequest<Courier[]>(`/api/${prefix(role)}/couriers?companyId=${encodeURIComponent(companyId)}`),
  createCourier: (role: OperationsRole, body: CreateCourierRequest) => apiRequest<CreateCourierResponse>(`/api/${prefix(role)}/couriers`, { method: "POST", body: jsonBody(body) }),
  tracking: (role: OperationsRole, orderId: string) => apiRequest<DeliveryTracking>(`/api/${prefix(role)}/orders/${orderId}/delivery`),
  assign: (role: OperationsRole, orderId: string, body: AssignCourierRequest) => apiRequest<DeliveryTracking>(`/api/${prefix(role)}/orders/${orderId}/delivery`, { method: "PUT", body: jsonBody(body) }),
  customerTracking: (orderId: string) => apiRequest<DeliveryTracking>(`/api/customer/orders/${orderId}/delivery`),
  notifications: () => apiRequest<CustomerNotification[]>("/api/customer/notifications"),
  myDeliveries: () => apiRequest<CourierDelivery[]>("/api/courier/deliveries"),
  setStatus: (assignmentId: string, body: CourierStatusRequest) => apiRequest<CourierDelivery>(`/api/courier/deliveries/${assignmentId}/status`, { method: "POST", body: jsonBody(body) }),
  deliver: (assignmentId: string, code: string) => apiRequest<CourierDelivery>(`/api/courier/deliveries/${assignmentId}/deliver`, { method: "POST", body: jsonBody({ code }) }),
};
