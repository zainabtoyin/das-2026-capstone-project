import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createAppServer } from './http/app.js';
import { Router } from './http/router.js';
import { registerApiRoutes } from './http/routes.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createBookingService } from './services/bookingService.js';
import { createEventService } from './services/eventService.js';
import { createWaitlistService } from './services/waitlistService.js';
import { createCheckinService } from './services/checkinService.js';
import { AUTH_SECRET, DATABASE_PATH, PORT } from './config.js';
import { createAuthService } from './services/authService.js';

// The one place where the layers are wired together. Tests call this too, and
// can pass in their own repository or payment gateway. With no repository, it
// uses an empty SQLite database in memory.
export function createTicketingServer({
  repository = createSqliteRepository(),
  paymentGateway = createMockPaymentGateway(),
  // The secret that signs login tokens. Tests pass their own.
  authSecret = AUTH_SECRET ?? randomBytes(32).toString('hex'),
  // A DIFFERENT secret for ticket QR codes. Set TICKET_SECRET in real use.
  ticketSecret = process.env.TICKET_SECRET ?? `${authSecret}:tickets`,
} = {}) {
  const eventService = createEventService({ repository });
  const waitlistService = createWaitlistService({ repository });
  const bookingService = createBookingService({
    repository,
    paymentGateway,
    onSeatsFreed: (tierId) => waitlistService.offerNext(tierId),
  });
  const checkinService = createCheckinService({ repository, ticketSecret });
  const authService = createAuthService({ repository, authSecret });
  const router = registerApiRoutes(new Router(), {
    eventService,
    bookingService,
    authService,
    authSecret,
    waitlistService,
    checkinService,
  });
  const server = createAppServer({ router });
  // Called on a timer by startServer, and directly by tests.
  server.runMaintenance = async () => ({
    expiredBookings: await bookingService.expireUnpaid(),
    expiredOffers: await waitlistService.expireOffers(),
  });
  return server;
}

// The real server keeps its data in a SQLite file, so it survives a restart.
export function startServer(port = PORT, databasePath = DATABASE_PATH) {
  const repository = createSqliteRepository({ path: databasePath });
  const server = createTicketingServer({ repository });
  const timer = setInterval(() => {
    server.runMaintenance().catch((error) => console.error('Maintenance failed:', error.message));
  }, 30_000);
  timer.unref();
  server.on('close', () => {
    clearInterval(timer);
    repository.close();
  });
  server.listen(port, () => {
    console.log(`Event ticketing server listening on port ${port}`);
    console.log(`Data is stored in ${databasePath}`);
  });

  const shutDown = () => server.close(() => process.exit(0));
  process.once('SIGINT', shutDown);
  process.once('SIGTERM', shutDown);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}