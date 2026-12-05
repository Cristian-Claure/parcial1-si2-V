import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { AuthorizationModule } from "../common/authz/authorization.module.js";
import { PlansModule } from "../plans/plans.module.js";
import { DatabaseModule } from "../database/database.module.js";
import { PushModule } from "../push/push.module.js";
import { CouponsModule } from "../coupons/coupons.module.js";
import { CommerceOperationsController } from "./commerce-operations.controller.js";
import { CommerceOperationsRepository } from "./commerce-operations.repository.js";
import { CommerceOperationsService } from "./commerce-operations.service.js";
import { OrderOperationsController } from "./order-operations.controller.js";
import { OrderOperationsRepository } from "./order-operations.repository.js";
import { OrderOperationsService } from "./order-operations.service.js";
import { OrdersController } from "./orders.controller.js";
import { OrdersRepository } from "./orders.repository.js";
import { OrdersService } from "./orders.service.js";

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule, PushModule, PlansModule, CouponsModule],
  controllers: [OrdersController, OrderOperationsController, CommerceOperationsController],
  providers: [OrdersRepository, OrdersService, OrderOperationsRepository, OrderOperationsService, CommerceOperationsRepository, CommerceOperationsService],
  exports: [OrderOperationsRepository],
})
export class OrdersModule {}
