import * as Sentry from "@sentry/nextjs";
import { sentryBaseOptions } from "./src/lib/sentryScrub";

Sentry.init({
  ...sentryBaseOptions,
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 0,
});
