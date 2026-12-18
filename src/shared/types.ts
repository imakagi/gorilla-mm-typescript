export type ApiResponse<T = Record<string, unknown>> = { success: boolean; error?: string } & T;

export interface AuthUser {
  id?: number;
  email: string | null;
  username: string | null;
  avatar: string | null;
  verified: boolean;
  two_fa_enabled: boolean;
  created_at: string | null;
  last_login: string | null;
  emergency_telegram: string | null;
  telegram_id?: string | number | null;
  telegram_username?: string | null;
}

export type DealStatus =
  | 'proposed' | 'accepted' | 'funded' | 'delivered'
  | 'completed' | 'cancelled' | 'disputed' | 'resolved';

export interface UserCard {
  id: number;
  username: string | null;
  avatar: string | null;
  verified: boolean;
  signed: boolean;
}

export interface Deal {
  id: number;
  public_id: string;
  initiator_id: number;
  counter_id: number;
  role_initiator: 'buyer' | 'seller';
  chain: string;
  asset_symbol: string;
  amount: string;
  seller_address: string;
  description: string;
  deadline_at: string | null;
  status: DealStatus;
  tx_hash: string | null;
  tx_verified: number | boolean;
  tx_verified_at: string | null;
  created_at: string;
  updated_at: string;
  [key: string]: unknown;
}

export interface DealEvent {
  id: number;
  deal_id: number;
  actor_id: number | null;
  event_kind: string;
  payload: string | null;
  created_at: string;
}

export interface MarketListing {
  id: number;
  public_id: string;
  seller_id: number;
  chain: string;
  asset_symbol: string;
  amount: string;
  description: string;
  title: string;
  category: string;
  condition_val: string;
  delivery_method: string;
  delivery_eta: string;
  status: string;
  request_count: number;
  created_at: string;
  updated_at: string;
  [key: string]: unknown;
}

export interface MarketRequest {
  id: number;
  public_id: string;
  listing_id: number;
  buyer_id: number;
  message: string;
  status: string;
  deal_id: number | null;
  created_at: string;
}

export interface AppNotification {
  id: number;
  user_id: number;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export interface CipherEnvelope {
  v: 1;
  kind: string;
  iv: string;
  payload: string;
  ek: string;
  reply?: unknown;
}
