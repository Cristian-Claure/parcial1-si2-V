import { Module } from "@nestjs/common";
import { AdminModule } from "./admin/admin.module.js";
import { AiModule } from "./ai/ai.module.js";
import { AuditModule } from "./audit/audit.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { CartModule } from "./cart/cart.module.js";
import { CatalogModule } from "./catalog/catalog.module.js";
import { CheckoutModule } from "./checkout/checkout.module.js";
import { CompaniesModule } from "./companies/companies.module.js";
import { AuthorizationModule } from "./common/authz/authorization.module.js";
import { RuntimeConfigModule } from "./common/config/runtime-config.module.js";
import { CustomerModule } from "./customer/customer.module.js";
import { HealthModule } from "./health/health.module.js";
import { InventoryModule } from "./inventory/inventory.module.js";
import { OrdersModule } from "./orders/orders.module.js";
import { PaymentsModule } from "./payments/payments.module.js";
import { PosModule } from "./pos/pos.module.js";
import { ReportsModule } from "./reports/reports.module.js";
import { MlModule } from "./ml/ml.module.js";
import { StorageModule } from "./storage/storage.module.js";
import { StoresModule } from "./stores/stores.module.js";
import { TryOnModule } from "./try-on/try-on.module.js";
import { PushModule } from "./push/push.module.js";
import { BootstrapModule } from "./bootstrap/bootstrap.module.js";
import { PlansModule } from "./plans/plans.module.js";
import { PlanPaymentsModule } from "./plan-payments/plan-payments.module.js";
import { PlatformModule } from "./platform/platform.module.js";
import { OnboardingModule } from "./onboarding/onboarding.module.js";
import { SyncModule } from "./sync/sync.module.js";
import { ReviewsModule } from "./reviews/reviews.module.js";
import { DeliveryModule } from "./delivery/delivery.module.js";
import { CouponsModule } from "./coupons/coupons.module.js";

@Module({
  imports: [
    RuntimeConfigModule,
    BootstrapModule,
    HealthModule,
    AuthModule,
    AuthorizationModule,
    CompaniesModule,
    PlansModule,
    PlanPaymentsModule,
    PlatformModule,
    OnboardingModule,
    SyncModule,
    AdminModule,
    CustomerModule,
    StoresModule,
    StorageModule,
    CatalogModule,
    InventoryModule,
    CartModule,
    CheckoutModule,
    OrdersModule,
    PaymentsModule,
    PosModule,
    TryOnModule,
    PushModule,
    AiModule,
    ReportsModule,
    MlModule,
    AuditModule,
    ReviewsModule,
    DeliveryModule,
    CouponsModule,
  ],
})
export class AppModule {}
