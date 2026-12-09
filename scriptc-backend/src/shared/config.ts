export const config = {
  port: Number(process.env.PORT ?? 3000),
  googleAiApiKey: process.env.GOOGLE_AI_API_KEY ?? "",
  // Required for POST /api/zakat/nisab-states/refresh.
  adminRefreshSecret: process.env.ADMIN_REFRESH_SECRET ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "mysql://root:password@localhost:3306/finance",
};
