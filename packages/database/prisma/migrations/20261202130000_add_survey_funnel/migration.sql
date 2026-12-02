ALTER TABLE "survey_responses" ADD COLUMN "submissionKey" UUID;
CREATE UNIQUE INDEX "survey_responses_submissionKey_key" ON "survey_responses"("submissionKey");

CREATE TABLE "survey_funnel_visits" (
    "id" UUID NOT NULL,
    "source" TEXT,
    "visitedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "contactedAt" TIMESTAMP(3),
    CONSTRAINT "survey_funnel_visits_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "survey_funnel_visits_visitedAt_idx" ON "survey_funnel_visits"("visitedAt");
