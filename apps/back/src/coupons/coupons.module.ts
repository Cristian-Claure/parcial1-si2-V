import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { AuthorizationModule } from "../common/authz/authorization.module.js";
import { DatabaseModule } from "../database/database.module.js";
import { PlansModule } from "../plans/plans.module.js";
import { AdminCouponsController, CustomerCouponsController } from "./coupons.controller.js";
import { CouponsRepository } from "./coupons.repository.js";
import { CouponsService } from "./coupons.service.js";
import { OrderPricingService } from "./order-pricing.service.js";

/** Módulo C: cupones y fidelización. Exporta el punto único de cálculo y el hook de puntos. */
@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule, PlansModule],
  controllers: [AdminCouponsController, CustomerCouponsController],
  providers: [CouponsRepository, OrderPricingService, CouponsService],
  exports: [OrderPricingService, CouponsService],
})
export class CouponsModule {}
