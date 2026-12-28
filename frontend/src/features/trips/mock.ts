import type { Trip } from './types';

export const mockTrips: Trip[] = [
  {
    id: 'trip-1',
    vehicle: {
      id: 'vehicle-1',
      model: 'اسکانیا مارال',
      plate_number: '۱۲ ع ۴۵۶ ایران ۷۸',
    },
    driver_name: 'مهدی رضایی',
    started_at: '2026-12-27T08:30:00Z',
    ended_at: '2026-12-27T12:45:00Z',
  },
  {
    id: 'trip-2',
    vehicle: {
      id: 'vehicle-2',
      model: 'ولوو ۷۹۰۰',
      plate_number: '۲۲ ب ۹۱۳ ایران ۱۱',
    },
    driver_name: 'علی محمدی',
    started_at: '2026-12-26T15:00:00Z',
    ended_at: '2026-12-26T18:20:00Z',
  },
  {
    id: 'trip-3',
    vehicle: {
      id: 'vehicle-3',
      model: 'مرسدس بنز ترایگو',
      plate_number: '۳۳ د ۷۴۰ ایران ۴۴',
    },
    driver_name: 'حسین کریمی',
    started_at: '2026-12-24T06:15:00Z',
    ended_at: '2026-12-24T10:50:00Z',
  },
];

export function getMockTrip(tripId: string | undefined): Trip | undefined {
  return mockTrips.find((trip) => trip.id === tripId);
}
