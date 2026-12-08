// The maintenance job (S10, S12): expire unpaid bookings and old waitlist offers.
// Tests call run() directly. The server calls it on a timer.
export function createMaintenance({ bookingService, waitlistService }) {
  return {
    async run() {
      const expiredBookings = await bookingService.expirePending();
      const expiredOffers = waitlistService ? await waitlistService.expireOffers() : 0;
      return { expiredBookings, expiredOffers };
    },
  };
}

export function startMaintenance(maintenance, everyMs = 30_000) {
  const timer = setInterval(() => {
    maintenance.run().catch((error) => console.error('Maintenance failed:', error.message));
  }, everyMs);
  timer.unref(); // never keeps the process alive on its own
  return () => clearInterval(timer);
}
