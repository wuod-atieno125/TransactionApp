require("dotenv").config();

const { getDarajaConfig, getPublicReadiness } = require("../modules/payments/darajaConfig");
const { verifyCredentials } = require("../modules/payments/darajaClient");

async function main() {
  const readiness = getPublicReadiness();
  if (!readiness.available) {
    console.error(JSON.stringify(readiness, null, 2));
    process.exitCode = 1;
    return;
  }

  await verifyCredentials(getDarajaConfig());
  console.log(`Daraja OAuth credentials validated for ${readiness.environment}.`);
}

main().catch((error) => {
  console.error(`Daraja readiness check failed: ${error.message}`);
  process.exitCode = 1;
});
