export type SupplierId = 'supplierA' | 'supplierB';

export type SimulationMode =
  | 'normal'
  | 'slow'
  | 'timeout'
  | 'empty'
  | 'error'
  | 'failTwice';

export interface HotelRate {
  hotelId: string;
  name: string;
  price: number;
}

export interface SupplierSimulationConfig {
  mode?: SimulationMode;
  delayMs?: number;
  priceOffset?: number;
  forcePrice?: number;
}

export interface SearchSimulationOptions {
  supplierA?: SupplierSimulationConfig;
  supplierB?: SupplierSimulationConfig;
  preset?: SimulationPresetId;
}

export type SimulationPresetId =
  | 'default'
  | 'a_cheaper'
  | 'b_cheaper'
  | 'tie'
  | 'a_slow_timeout'
  | 'b_slow_timeout'
  | 'a_fail_twice'
  | 'a_fails_b_succeeds'
  | 'b_fails_a_succeeds'
  | 'a_empty'
  | 'both_empty'
  | 'both_fail';

export interface SearchHotelsRequest {
  city: string;
  checkIn: string;
  checkOut: string;
  searchId?: string;
  simulate?: SearchSimulationOptions;
}

export interface WorkflowSearchInput {
  city: string;
  checkIn: string;
  checkOut: string;
  searchId: string;
  supplierBaseUrl: string;
  timeoutMs?: number;
  simulate?: {
    supplierA?: SupplierSimulationConfig;
    supplierB?: SupplierSimulationConfig;
  };
}

export type SupplierOutcomeStatus =
  | 'success'
  | 'empty'
  | 'timeout'
  | 'error'
  | 'cancelled';

export interface SupplierAttemptResult {
  supplier: SupplierId;
  status: SupplierOutcomeStatus;
  hotels: HotelRate[];
  bestHotel: HotelRate | null;
  attempts: number;
  elapsedMs: number;
  errorMessage?: string;
}

export interface ExecutionEvent {
  timestampMs: number;
  elapsedMs: number;
  supplier?: SupplierId;
  type:
    | 'workflow_started'
    | 'supplier_started'
    | 'supplier_retry'
    | 'supplier_succeeded'
    | 'supplier_empty'
    | 'supplier_timeout'
    | 'supplier_failed'
    | 'supplier_cancelled'
    | 'rate_selected'
    | 'workflow_cancelled'
    | 'workflow_failed'
    | 'workflow_empty';
  message: string;
}

export type SearchResultStatus = 'found' | 'empty' | 'error' | 'cancelled';

export interface SearchHotelsResponse {
  status: SearchResultStatus;
  searchId: string;
  city: string;
  checkIn: string;
  checkOut: string;
  hotelId?: string;
  name?: string;
  price?: number;
  supplier?: SupplierId;
  message: string;
  executionMode: 'temporal' | 'local';
  details: {
    supplierA: SupplierAttemptResult;
    supplierB: SupplierAttemptResult;
    selectionReason: string;
    events: ExecutionEvent[];
    elapsedMs: number;
  };
}

export interface SimulationPresetDefinition {
  id: SimulationPresetId;
  label: string;
  description: string;
  supplierA: SupplierSimulationConfig;
  supplierB: SupplierSimulationConfig;
}
