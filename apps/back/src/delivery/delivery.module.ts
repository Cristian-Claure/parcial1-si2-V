import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { AuthorizationModule } from "../common/authz/authorization.module.js";
import { DatabaseModule } from "../database/database.module.js";
import { OrdersModule } from "../orders/orders.module.js";
import { PaymentsModule } from "../payments/payments.module.js";
import { PlansModule } from "../plans/plans.module.js";
import { PushModule } from "../push/push.module.js";
import { CourierDeliveriesController, CustomerDeliveryController, DeliveryOperationsController } from "./delivery.controller.js";
import { DeliveryRepository } from "./delivery.repository.js";
import { DeliveryService } from "./delivery.service.js";

/** Módulo B: seguimiento de envíos con repartidor (rol COURIER). */
@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule, PlansModule, PushModule, OrdersModule, PaymentsModule],
  controllers: [DeliveryOperationsController, CourierDeliveriesController, CustomerDeliveryController],
  providers: [DeliveryRepository, DeliveryService],
  exports: [DeliveryRepository],
})
export class DeliveryModule {}
