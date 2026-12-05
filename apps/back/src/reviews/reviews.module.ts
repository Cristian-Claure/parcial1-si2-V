import { Module } from "@nestjs/common";
import { StructuredCompletionService } from "../ai/structured-completion.js";
import { AuthModule } from "../auth/auth.module.js";
import { AuthorizationModule } from "../common/authz/authorization.module.js";
import { DatabaseModule } from "../database/database.module.js";
import { PlansModule } from "../plans/plans.module.js";
import { CustomerReviewsController, PublicReviewsController, ReviewModerationController } from "./reviews.controller.js";
import { ReviewsRepository } from "./reviews.repository.js";
import { ReviewsService } from "./reviews.service.js";
import { ReviewSummaryService } from "./review-summary.service.js";

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule, PlansModule],
  controllers: [PublicReviewsController, CustomerReviewsController, ReviewModerationController],
  providers: [ReviewsRepository, ReviewsService, ReviewSummaryService, StructuredCompletionService],
})
export class ReviewsModule {}
