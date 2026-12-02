import { API_URL } from '../constants/config';
import { getAuthToken, authedFetch } from './authService';
import { CartItem } from '../types/cart';
import { peekJson } from '../offline/cache';
import { submitWrite, WriteResult } from '../offline/outbox';

export interface OrderItem {
  id: number;
  product_details: {
    id: number;
    name: string;
    price: number;
    image: string | null;
  };
  quantity: number;
  price: number;
}

export interface Order {
  id: number;
  user: string;
  items: OrderItem[];
  total_price: number;
  status: string;
  shipping_address: string;
  /**
   * Map pin snapshotted at checkout — 6dp decimal strings, null when the
   * customer never dropped one. Optional so older cached shapes still parse.
   */
  shipping_latitude?: string | null;
  shipping_longitude?: string | null;
  /** Saved-address name the order was placed from; '' when unnamed. */
  shipping_label?: string;
  payment_method: string;
  show_to_rider?: boolean;
  is_pinned?: boolean;
  pinned_at?: string | null;
  created_at: string;
  // Delivery fields
  number_of_bottles?: number;
  delivery_status?: string;
  delivery_status_updated_at?: string | null;
  cash_received?: boolean;
  cash_amount?: number;
  delivery_notes?: string;
  /** Dynamic per-account permissions resolved by the backend for the viewer. */
  receipt_permissions?: {
    can_print_receipt: boolean;
    can_share_receipt: boolean;
    can_view_customer_history?: boolean;
  };
  can_view_customer_history?: boolean;
  /** Rider view only: what became of an Online tap on this delivery. */
  online_claim?: { amount: string; status: 'waiting' | 'confirmed' | 'not_found' } | null;
}

export interface DeliveryStatus {
  id: number;
  name: string;
  color: string;
  background_color: string;
  border_color: string;
  order: number;
}

export interface CreateOrderPayload {
  items: {
    product_id: number;
    quantity: number;
    price: number;
  }[];
  total_price: number;
  /**
   * The chosen address book entry. The server copies its text, parts, pin and
   * label onto the order, so a later edit or delete of the entry cannot change
   * where a past order went.
   *
   * Note there is no shipping_latitude/longitude here on purpose: the order
   * serializer's create() overwrites both from the saved address whenever
   * address_id is present, so a pin sent alongside it would be discarded.
   * Checkout PATCHes the address instead — see CheckoutScreen.
   */
  address_id?: number;
  /** Only needed when no address_id is sent; the API 400s if both are absent. */
  shipping_address?: string;
  payment_method: string;
  payment_number?: string | null;
}

/**
 * Place an order. Saved on the phone first (offline/outbox.ts): with no signal
 * it is sent later, and `{ queued: true }` comes back instead of the order.
 *
 * `preview` is how the order shows in "My orders" until the server has it.
 */
export const createOrder = (
  orderData: CreateOrderPayload,
  preview?: Partial<Order>,
): Promise<WriteResult<Order>> =>
  submitWrite<Order>({
    kind: 'customer-order',
    method: 'POST',
    url: `${API_URL}/orders/`,
    body: orderData,
    label: `New order, PKR ${Number(orderData.total_price || 0).toLocaleString('en-PK')}`,
    preview,
  });

const ORDERS_URL = `${API_URL}/orders/`;
const DELIVERY_ORDERS_URL = `${API_URL}/orders/delivery/orders/`;

/** The customer's orders as last seen, for an instant first paint. */
export const peekOrders = () => peekJson<Order[]>(ORDERS_URL);

/** The rider's deliveries as last seen, for an instant first paint. */
export const peekDeliveryOrders = (): Order[] | undefined => {
  const data = peekJson<any>(DELIVERY_ORDERS_URL);
  if (!data) return undefined;
  const list = data.value || data;
  return Array.isArray(list) ? list : undefined;
};

export const getOrders = async () => {
  try {
    const response = await authedFetch(ORDERS_URL);

    if (!response.ok) {
      throw new Error(`Failed to fetch orders (error ${response.status})`);
    }

    return await response.json();
  } catch (error) {
    console.error('Get orders error:', error);
    throw error;
  }
};

// Delivery Boy Functions
export const getDeliveryOrders = async () => {
  try {
    const response = await authedFetch(DELIVERY_ORDERS_URL);

    if (!response.ok) {
      throw new Error(`Failed to fetch delivery orders (error ${response.status})`);
    }

    const data = await response.json();
    // Backend returns {value: [...], Count: n}, extract the array
    return data.value || data;
  } catch (error) {
    console.error('Get delivery orders error:', error);
    throw error;
  }
};

/**
 * One order, straight from the server.
 *
 * The detail screen is opened with a snapshot captured when the rider tapped
 * the row, and a snapshot cannot know that the order has since been delivered,
 * cancelled by the office, or closed on another device. Everything that screen
 * locks depends on the CURRENT state, so it re-reads it here.
 */
export const getDeliveryOrder = async (orderId: number) => {
  const response = await authedFetch(`${API_URL}/orders/delivery/orders/${orderId}/`);
  if (!response.ok) throw new Error(`Failed to fetch order ${orderId}`);
  return response.json();
};

export const getDeliverySettings = async () => {
  const response = await authedFetch(`${API_URL}/orders/delivery/settings/`);
  if (!response.ok) throw new Error(`Failed to fetch delivery settings`);
  return response.json();
};

/**
 * The rider's "Mark as delivered". Saved on the phone first (offline/outbox.ts),
 * so a rider with no signal at the door can still close the delivery; it is
 * sent the moment the signal returns, and `{ queued: true }` comes back.
 *
 * When the server refuses it ("This delivery is complete and can no longer be
 * changed."), the server's own reason is thrown, as before.
 */
export const updateOrderStatus = (
  orderId: number,
  status: string,
  additionalData?: any,
  label?: string,
): Promise<WriteResult<Order>> => {
  const body = { status, ...additionalData };
  return submitWrite<Order>({
    kind: 'rider-delivery',
    method: 'PATCH',
    url: `${API_URL}/orders/delivery/orders/${orderId}/`,
    body,
    label: label || `Order #${orderId} delivered`,
    refId: orderId,
    // How the order shows on this phone until the server has it. The server
    // sets Delivered itself when the rider submits.
    preview: {
      ...additionalData,
      status: 'Delivered',
      delivery_status: 'Delivered',
      delivery_status_updated_at: new Date().toISOString(),
    },
  });
};

export interface CustomerHistoryOrderItem {
  id: number;
  product_name: string;
  quantity: number;
  price: string;
}

export interface CustomerHistoryOrder {
  id: number;
  created_at: string;
  status: string;
  delivery_status: string;
  total_price: string;
  gross_amount: string;
  discount_amount: string;
  payment_method: string;
  is_paid: boolean;
  cash_received: boolean;
  cash_amount: string;
  number_of_bottles: number;
  shipping_address: string;
  items: CustomerHistoryOrderItem[];
}

export interface CustomerHistoryPayment {
  id: number;
  entry_date: string;
  entry_type: string;
  entry_type_display: string;
  amount: string;
  description: string;
  receipt_number: string | null;
}

export interface RiderCustomerHistory {
  customer: {
    id: number;
    customer_code: string | null;
    name: string;
    phone_number: string | null;
    remaining_previous_balance: string;
    online_waiting: string;
    bottles_held: number;
    total_orders: number;
    delivered_orders: number;
  };
  recent_orders: CustomerHistoryOrder[];
  recent_payments: CustomerHistoryPayment[];
}

export const getRiderCustomerHistory = async (userId: number): Promise<RiderCustomerHistory> => {
  const response = await authedFetch(`${API_URL}/orders/delivery/customers/${userId}/history/`);
  if (!response.ok) {
    let message = `Failed to load customer history (${response.status})`;
    try {
      const data = await response.json();
      message = data?.detail || data?.error || message;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(message);
  }
  return await response.json();
};

export const getDeliveryStats = async () => {
  try {
    const response = await authedFetch(`${API_URL}/orders/delivery/stats/`);

    if (!response.ok) {
      throw new Error(`Failed to fetch delivery stats (error ${response.status})`);
    }

    return await response.json();
  } catch (error) {
    console.error('Get delivery stats error:', error);
    throw error;
  }
};

export const updateAvailability = async (isAvailable: boolean) => {
  const token = await getAuthToken();
  try {
    const response = await fetch(`${API_URL}/orders/delivery/availability/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({ is_available: isAvailable }),
    });

    if (!response.ok) {
      throw new Error(`Failed to update availability (error ${response.status})`);
    }

    return await response.json();
  } catch (error) {
    console.error('Update availability error:', error);
    throw error;
  }
};

export const getDeliveryStatuses = async (): Promise<DeliveryStatus[]> => {
  try {
    const response = await authedFetch(`${API_URL}/orders/delivery/statuses/`);

    if (!response.ok) {
      throw new Error(`Failed to fetch delivery statuses (error ${response.status})`);
    }

    const data = await response.json();
    // Backend might return {value: [...]} or just [...], handle both
    return Array.isArray(data) ? data : (data.value || []);
  } catch (error) {
    console.error('Get delivery statuses error:', error);
    throw error;
  }
};
