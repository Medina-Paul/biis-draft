import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  auth: true,
  aiGateway: true,
  buckets: {
    "blotter-scans": {}, // private by default; accessed via presigned URLs only
  },
});
