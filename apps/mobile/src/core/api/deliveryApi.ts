import type { CompanyResponse, CourierDelivery, CourierStatusRequest, CustomerNotification, DeliveryTracking } from "@velora/contracts";
import { apiRequest, jsonBody } from "./apiClient";

/** Módulo B · envíos (repartidor y cliente) en el móvil. */
export const deliveryApi = {
  courierCompany: () => apiRequest<CompanyResponse>("/api/courier/company"),
  myDeliveries: () => apiRequest<CourierDelivery[]>("/api/courier/deliveries"),
  delivery: (assignmentId: string) => apiRequest<CourierDelivery>(`/api/courier/deliveries/${assignmentId}`),
  setStatus: (assignmentId: string, body: CourierStatusRequest) => apiRequest<CourierDelivery>(`/api/courier/deliveries/${assignmentId}/status`, { method: "POST", body: jsonBody(body) }),
  deliver: (assignmentId: string, code: string) => apiRequest<CourierDelivery>(`/api/courier/deliveries/${assignmentId}/deliver`, { method: "POST", body: jsonBody({ code }) }),
  customerTracking: (orderId: string) => apiRequest<DeliveryTracking>(`/api/customer/orders/${orderId}/delivery`),
  notifications: () => apiRequest<CustomerNotification[]>("/api/customer/notifications"),
};
