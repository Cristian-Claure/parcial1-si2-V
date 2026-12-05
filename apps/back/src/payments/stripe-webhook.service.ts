import {
  Injectable,
  Logger,
} from "@nestjs/common";

import type { StripeCharged } from "./payments.repository.js";

import {
  PaymentsRepository,
} from "./payments.repository.js";

import {
  StripeGatewayService,
} from "./stripe-gateway.service.js";

import { CustomerPushService } from "../push/customer-push.service.js";
import { StripePlanService } from "./stripe-plan.service.js";

@Injectable()
export class StripeWebhookService {
  private readonly logger = new Logger("StripeWebhookService");

  constructor(
    private readonly stripe:
      StripeGatewayService,

    private readonly payments:
      PaymentsRepository,

    private readonly push?:
      CustomerPushService,

    private readonly plans?:
      StripePlanService,
  ) {}

  async handle(
    payload:
      string,
    signature:
      string,
  ): Promise<void> {
    const event =
      this.stripe
        .verifyWebhook(
          payload,
          signature,
        );

    const session =
      this.session(
        event.data.object,
      );

    if (!session) {
      return;
    }

    // Fase 5: las sesiones de pago de plan se revalidan contra Stripe y activan el plan al pagarse.
    if (
      this.plans &&
      event.type.startsWith("checkout.session.") &&
      (await this.plans.reconcile(session.id, "WEBHOOK")) !== "NOT_PLAN"
    ) {
      return;
    }


    switch (
      event.type
    ) {
      case "checkout.session.completed":
        if (
          session.paymentStatus
            .toLowerCase() ===
          "paid"
        ) {
          const completedTransitioned = await this.payments
            .stripePaid(
              session.id,
              "Pago confirmado por webhook firmado de Stripe.",
              this.charged(session),
            );
          if (completedTransitioned) this.push?.stripeConfirmed(session.id);
        }

        return;

      case "checkout.session.async_payment_succeeded":
        const asyncPaidTransitioned = await this.payments
          .stripePaid(
            session.id,
            "Pago confirmado por webhook firmado de Stripe.",
            this.charged(session),
          );
        if (asyncPaidTransitioned) this.push?.stripeConfirmed(session.id);

        return;

      case "checkout.session.expired":
      case "checkout.session.async_payment_failed":
        const failedTransitioned = await this.payments
          .stripeFailed(
            session.id,
            "Stripe informó que la sesión expiró o el pago asíncrono falló.",
          );
        if (failedTransitioned) this.push?.stripeFailed(session.id);

        return;

      default:
        return;
    }
  }

  /** Comparación de monto y moneda contra el pago del pedido (si no coinciden: PENDING_REVIEW). */
  private charged(session: { id: string; amountTotal: number | null; currency: string | null }): StripeCharged {
    return {
      amountMinor: session.amountTotal,
      currency: session.currency,
      toMinor: (amount) => this.stripe.toMinorUnitsPublic(amount),
      onReview: () => this.logger.warn(`Pago Stripe ${session.id} en revisión: monto o moneda no coinciden con el pedido.`),
    };
  }

  private session(
    value:
      unknown,
  ): {
    id:
      string;

    paymentStatus:
      string;

    amountTotal:
      number | null;

    currency:
      string | null;
  } |
    null {
    if (
      typeof value !==
        "object" ||
      value ===
        null
    ) {
      return null;
    }

    const session =
      value as {
        id?:
          unknown;

        payment_status?:
          unknown;

        amount_total?:
          unknown;

        currency?:
          unknown;
      };

    if (
      typeof session.id !==
        "string"
    ) {
      return null;
    }

    return {
      id:
        session.id,

      paymentStatus:
        typeof session.payment_status ===
          "string"
          ? session.payment_status
          : "",

      // Módulo C: lo cobrado según el evento firmado (unidades menores y moneda).
      amountTotal:
        typeof session.amount_total === "number" ? session.amount_total : null,

      currency:
        typeof session.currency === "string" ? session.currency : null,
    };
  }
}
