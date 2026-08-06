// Shared delivery adapter interface for Kyemp3 edge functions.
//
// A real partner (e.g. Glovo, GIG Logistics, Sendghana) can be integrated by
// implementing DeliveryAdapter and returning it from getDeliveryAdapter().
// The fulfillment edge function only ever talks to this interface, so the rest
// of the pipeline is untouched when a courier is added.

export interface DeliveryOrder {
  orderRef: string;
  poolTitle: string;
  recipientName: string;
  recipientPhone: string;
}

export interface DeliveryShipment {
  trackingRef: string;
  partner: string;
}

export interface DeliveryAdapter {
  createShipment(order: DeliveryOrder): Promise<DeliveryShipment>;
  trackShipment(trackingRef: string): Promise<{ status: string; detail: string } | null>;
}

// Placeholder adapter used until a real courier is configured. Generates a
// deterministic-looking local tracking reference.
class LocalAdapter implements DeliveryAdapter {
  async createShipment(order: DeliveryOrder): Promise<DeliveryShipment> {
    const trackingRef =
      `K3${Date.now().toString(36).toUpperCase()}` +
      order.orderRef.replace(/-/g, "").slice(-4).toUpperCase();
    return { trackingRef, partner: "Kyemp3 Courier" };
  }

  async trackShipment(trackingRef: string): Promise<{ status: string; detail: string } | null> {
    return { status: "in_transit", detail: `Shipment ${trackingRef} is on its way.` };
  }
}

export function getDeliveryAdapter(): DeliveryAdapter {
  return new LocalAdapter();
}
