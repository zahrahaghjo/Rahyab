export interface Vehicle {
  id: string;
  model: string;
  plate_number: string;
}

export interface Trip {
  id: string;
  vehicle: Vehicle;
  driver_name: string | null;
  started_at: string;
  ended_at: string | null;
}
