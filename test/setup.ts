import dotenv from 'dotenv';
// `override`: a DATABASE_URL already in the shell (from sourcing .env, say) must NOT win over the test
// one, or the tests below would empty the development database.
dotenv.config({ path: '.env.test', override: true });

// Last line of defence: the integration tests delete whole tables, so refuse to start on a database
// that is not clearly a test one.
const databaseName = new URL(process.env.DATABASE_URL ?? 'postgres://x/none')
  .pathname;
if (!/test/i.test(databaseName)) {
  throw new Error(
    `Refusing to run tests: DATABASE_URL points to "${databaseName.slice(1)}", which is not a test database (its name must contain "test").`,
  );
}

// Background jobs run inside the request here, so a sent email is in the mailbox when the call returns.
// The RabbitMQ-backed queue has its own e2e suite.
process.env.NODE_ENV = 'test';
process.env.JOB_QUEUE = 'inline';
