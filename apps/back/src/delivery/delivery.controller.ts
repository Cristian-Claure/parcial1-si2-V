import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import {
  assignCourierRequestSchema, courierListQuerySchema, courierStatusRequestSchema, createCourierRequestSchema, deliverRequestSchema,
  type AssignCourierRequest, type Courier, type CourierDelivery, type CourierListQuery, type CourierStatusRequest, type CreateCourierRequest,
  type CreateCourierResponse, type CustomerNotification, type DeliverRequest, type DeliveryTracking,
} from "@velora/contracts";
import { BearerAuthGuard } from "../auth/bearer-auth.guard.js";
import type { AuthPrincipal } from "../auth/security.js";
import { RequireRoles } from "../common/authz/roles.decorator.js";
import { RolesGuard } from "../common/authz/roles.guard.js";
import { ApiHttpError } from "../common/http/api-http.error.js";
import type { AuthenticatedRequest } from "../common/http/authenticated-request.js";
import { ZodValidationPipe } from "../common/http/zod-validation.pipe.js";
import { DeliveryService } from "./delivery.service.js";

function principal(request: AuthenticatedRequest): AuthPrincipal {
  if (!request.authPrincipal) throw new ApiHttpError(401, "No autenticado.");
  return request.authPrincipal;
}

/** Encargado (su sucursal) y propietario (sus sucursales): repartidores y asignación. */
@Controller("api")
@UseGuards(BearerAuthGuard, RolesGuard)
@RequireRoles("ADMIN", "STORE_MANAGER")
export class DeliveryOperationsController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get(["admin/couriers", "manager/couriers"])
  couriers(@Req() request: AuthenticatedRequest, @Query(new ZodValidationPipe(courierListQuerySchema)) query: CourierListQuery): Promise<Courier[]> {
    return this.delivery.listCouriers(principal(request), query.companyId);
  }

  @Post(["admin/couriers", "manager/couriers"])
  createCourier(@Req() request: AuthenticatedRequest, @Body(new ZodValidationPipe(createCourierRequestSchema)) body: CreateCourierRequest): Promise<CreateCourierResponse> {
    return this.delivery.createCourier(principal(request), body);
  }

  @Get(["admin/orders/:orderId/delivery", "manager/orders/:orderId/delivery"])
  tracking(@Req() request: AuthenticatedRequest, @Param("orderId", new ParseUUIDPipe()) orderId: string): Promise<DeliveryTracking> {
    return this.delivery.managerTracking(principal(request), orderId);
  }

  @Put(["admin/orders/:orderId/delivery", "manager/orders/:orderId/delivery"])
  assign(
    @Req() request: AuthenticatedRequest,
    @Param("orderId", new ParseUUIDPipe()) orderId: string,
    @Body(new ZodValidationPipe(assignCourierRequestSchema)) body: AssignCourierRequest,
  ): Promise<DeliveryTracking> {
    return this.delivery.assign(principal(request), orderId, body);
  }
}

/** Repartidor: solo sus entregas. */
@Controller("api/courier/deliveries")
@UseGuards(BearerAuthGuard, RolesGuard)
@RequireRoles("COURIER")
export class CourierDeliveriesController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get()
  list(@Req() request: AuthenticatedRequest): Promise<CourierDelivery[]> {
    return this.delivery.courierDeliveries(principal(request));
  }

  @Get(":assignmentId")
  detail(@Req() request: AuthenticatedRequest, @Param("assignmentId", new ParseUUIDPipe()) assignmentId: string): Promise<CourierDelivery> {
    return this.delivery.courierDelivery(principal(request), assignmentId);
  }

  @Post(":assignmentId/status")
  @HttpCode(HttpStatus.OK)
  status(
    @Req() request: AuthenticatedRequest,
    @Param("assignmentId", new ParseUUIDPipe()) assignmentId: string,
    @Body(new ZodValidationPipe(courierStatusRequestSchema)) body: CourierStatusRequest,
  ): Promise<CourierDelivery> {
    return this.delivery.courierStatus(principal(request), assignmentId, body);
  }

  @Post(":assignmentId/deliver")
  @HttpCode(HttpStatus.OK)
  deliver(
    @Req() request: AuthenticatedRequest,
    @Param("assignmentId", new ParseUUIDPipe()) assignmentId: string,
    @Body(new ZodValidationPipe(deliverRequestSchema)) body: DeliverRequest,
  ): Promise<CourierDelivery> {
    return this.delivery.deliver(principal(request), assignmentId, body);
  }
}

/** Cliente: línea de tiempo y código solo de SUS pedidos; notificaciones derivadas de los eventos. */
@Controller("api/customer")
@UseGuards(BearerAuthGuard, RolesGuard)
@RequireRoles("CUSTOMER")
export class CustomerDeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get("orders/:orderId/delivery")
  tracking(@Req() request: AuthenticatedRequest, @Param("orderId", new ParseUUIDPipe()) orderId: string): Promise<DeliveryTracking> {
    return this.delivery.customerTracking(principal(request), orderId);
  }

  @Get("notifications")
  notifications(@Req() request: AuthenticatedRequest): Promise<CustomerNotification[]> {
    return this.delivery.customerNotifications(principal(request));
  }
}
