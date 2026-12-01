import { nearestCourierLandmark } from '../race/courier.js';
import { getCampusProvider } from '../world/registry.js';

export function getRideLocation(query, rider) {
  const [x, , z] = rider.position;
  const provider = getCampusProvider(query.campus, query.mapRevision);
  const location = provider?.rideLocationAt?.(x, z, nearestCourierLandmark);
  const streetName = provider?.roadNameAt?.(x, z);
  const roadName = location?.roadName ?? streetName ?? provider?.localRoadNameAt?.(x, z)
    ?? nearestCourierLandmark(query.campus, x, z, 38) ?? provider?.roadLabel
    ?? (rider.paved ? provider?.roadLabelWhenPaved : null);
  const surface = location?.surface ?? (rider.paved ? 'paved' : rider.surfaceKind === 'gravel' ? 'gravel' : 'grass');
  return { roadName, surface, streetName };
}
