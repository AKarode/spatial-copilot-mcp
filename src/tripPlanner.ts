import { Client } from "@googlemaps/google-maps-services-js";

export interface Location {
  lat: number;
  lng: number;
  address: string;
}

export interface Waypoint {
  location: Location;
  stopover: boolean;
}

export interface TripPlan {
  origin: Location;
  destination: Location;
  waypoints: Waypoint[];
  totalDistance: string;
  totalDuration: string;
  googleMapsUrl: string;
}

export interface PreciseLocation extends Location {
  name: string;
  placeId?: string;
  types: string[];
}

export interface OptimizedTripPlan extends TripPlan {
  optimization: {
    permutationsTested: number;
    totalPermutations: number;
    timeSavings: string;
    routeOrder: string[];
  };
}

type GoogleMapsClient = Pick<
  Client,
  "findPlaceFromText" | "geocode" | "directions" | "distancematrix"
>;

export interface TripPlanner {
  findLocation(query: string): Promise<Location>;
  findPreciseLocation(query: string, area?: string): Promise<PreciseLocation>;
  generateGoogleMapsUrl(
    origin: Location,
    destination: Location,
    waypoints?: Waypoint[],
    optimize?: boolean
  ): string;
  planTrip(args: {
    origin: string;
    destination: string;
    waypoints?: Array<{ location: string; stopover?: boolean }>;
    optimize?: boolean;
  }): Promise<TripPlan>;
  planTripWithDistanceConstraints(args: {
    origin: string;
    destination: string;
    waypoints: Array<{
      location: string;
      distanceFromOrigin: number;
      stopover?: boolean;
    }>;
  }): Promise<TripPlan>;
  optimizeRoute(args: {
    origin: string;
    destination: string;
    waypoints: string[];
    maxPermutations?: number;
  }): Promise<OptimizedTripPlan>;
}

export function createTripPlanner(client: GoogleMapsClient): TripPlanner {
  async function findLocation(query: string): Promise<Location> {
    try {
      const placesResponse = await client.findPlaceFromText({
        params: {
          input: query,
          inputtype: "textquery" as any,
          fields: ["formatted_address", "geometry", "name", "place_id"],
          key: process.env.GOOGLE_MAPS_API_KEY!,
        },
      });

      if (placesResponse.data.candidates && placesResponse.data.candidates.length > 0) {
        const candidate = placesResponse.data.candidates[0];
        const location = candidate.geometry?.location;

        if (location) {
          return {
            lat: location.lat,
            lng: location.lng,
            address: candidate.formatted_address || query,
          };
        }
      }

      const geocodeResponse = await client.geocode({
        params: {
          address: query,
          key: process.env.GOOGLE_MAPS_API_KEY!,
        },
      });

      if (geocodeResponse.data.results.length === 0) {
        throw new Error(`No results found for location: ${query}`);
      }

      const result = geocodeResponse.data.results[0];
      const location = result.geometry.location;

      return {
        lat: location.lat,
        lng: location.lng,
        address: result.formatted_address,
      };
    } catch (error) {
      throw new Error(`Failed to find location '${query}': ${error}`);
    }
  }

  async function findPreciseLocation(query: string, area?: string): Promise<PreciseLocation> {
    try {
      const searchQuery = area ? `${query} ${area}` : query;

      const placesResponse = await client.findPlaceFromText({
        params: {
          input: searchQuery,
          inputtype: "textquery" as any,
          fields: ["formatted_address", "geometry", "name", "place_id", "types"],
          key: process.env.GOOGLE_MAPS_API_KEY!,
        },
      });

      if (!placesResponse.data.candidates || placesResponse.data.candidates.length === 0) {
        throw new Error(`No precise location found for: ${query}`);
      }

      const candidate = placesResponse.data.candidates[0];
      const location = candidate.geometry?.location;

      if (!location) {
        throw new Error(`No coordinates found for: ${query}`);
      }

      return {
        lat: location.lat,
        lng: location.lng,
        address: candidate.formatted_address || query,
        name: candidate.name || query,
        placeId: candidate.place_id,
        types: candidate.types || [],
      };
    } catch (error) {
      throw new Error(`Error finding precise location: ${error}`);
    }
  }

  async function getRoute(
    origin: Location,
    destination: Location,
    waypoints: Waypoint[] = [],
    optimize: boolean = true
  ): Promise<any> {
    try {
      const waypointStrings = waypoints.map(wp => `${wp.location.lat},${wp.location.lng}`);

      if (optimize && waypointStrings.length > 0) {
        waypointStrings.unshift("optimize:true");
      }

      const response = await client.directions({
        params: {
          origin: `${origin.lat},${origin.lng}`,
          destination: `${destination.lat},${destination.lng}`,
          waypoints: waypointStrings,
          key: process.env.GOOGLE_MAPS_API_KEY!,
        },
      });

      if (response.data.routes.length === 0) {
        throw new Error("No route found");
      }

      return response.data.routes[0];
    } catch (error) {
      throw new Error(`Failed to get route: ${error}`);
    }
  }

  function generateGoogleMapsUrl(
    origin: Location,
    destination: Location,
    waypoints: Waypoint[] = [],
    optimize: boolean = true
  ): string {
    const baseUrl = "https://www.google.com/maps/dir/";
    const queryParams = new URLSearchParams({
      api: "1",
      origin: `${origin.lat},${origin.lng}`,
      destination: `${destination.lat},${destination.lng}`,
      travelmode: "driving",
    });

    if (waypoints.length > 0) {
      const waypointStrings = waypoints.map(wp => `${wp.location.lat},${wp.location.lng}`);
      if (optimize && waypointStrings.length > 0) {
        waypointStrings.unshift("optimize:true");
      }
      queryParams.set("waypoints", waypointStrings.join("|"));
    }

    return `${baseUrl}?${queryParams.toString()}`;
  }

  async function planTrip(args: {
    origin: string;
    destination: string;
    waypoints?: Array<{ location: string; stopover?: boolean }>;
    optimize?: boolean;
  }): Promise<TripPlan> {
    const { origin, destination, waypoints = [], optimize = true } = args;

    const originLocation = await findLocation(origin);
    const destinationLocation = await findLocation(destination);

    const waypointLocations: Waypoint[] = await Promise.all(
      waypoints.map(async wp => {
        const location = await findLocation(wp.location);
        return {
          location,
          stopover: wp.stopover ?? true,
        };
      })
    );

    const route = await getRoute(originLocation, destinationLocation, waypointLocations, optimize);

    let orderedWaypoints = waypointLocations;
    if (optimize && Array.isArray(route.waypoint_order) && route.waypoint_order.length > 0) {
      orderedWaypoints = route.waypoint_order.map((index: number) => waypointLocations[index]);
    }

    const legs = route.legs;
    const totalDistance = legs.reduce((sum: number, leg: any) => sum + leg.distance.value, 0);
    const totalDuration = legs.reduce((sum: number, leg: any) => sum + leg.duration.value, 0);

    const distanceKm = (totalDistance / 1000).toFixed(1);
    const durationHours = Math.floor(totalDuration / 3600);
    const durationMinutes = Math.floor((totalDuration % 3600) / 60);

    return {
      origin: originLocation,
      destination: destinationLocation,
      waypoints: orderedWaypoints,
      totalDistance: `${distanceKm} km`,
      totalDuration: `${durationHours}h ${durationMinutes}m`,
      googleMapsUrl: generateGoogleMapsUrl(originLocation, destinationLocation, orderedWaypoints, optimize),
    };
  }

  async function planTripWithDistanceConstraints(args: {
    origin: string;
    destination: string;
    waypoints: Array<{ location: string; distanceFromOrigin: number; stopover?: boolean }>;
  }): Promise<TripPlan> {
    const { origin, destination, waypoints } = args;

    const originLocation = await findLocation(origin);
    const destinationLocation = await findLocation(destination);

    const sortedWaypoints = [...waypoints].sort((a, b) => a.distanceFromOrigin - b.distanceFromOrigin);

    const waypointLocations: Waypoint[] = [];
    for (const wp of sortedWaypoints) {
      const location = await findLocation(wp.location);
      waypointLocations.push({
        location,
        stopover: wp.stopover ?? true,
      });
    }

    const route = await getRoute(originLocation, destinationLocation, waypointLocations);

    const legs = route.legs;
    const totalDistance = legs.reduce((sum: number, leg: any) => sum + leg.distance.value, 0);
    const totalDuration = legs.reduce((sum: number, leg: any) => sum + leg.duration.value, 0);

    const distanceKm = (totalDistance / 1000).toFixed(1);
    const durationHours = Math.floor(totalDuration / 3600);
    const durationMinutes = Math.floor((totalDuration % 3600) / 60);

    return {
      origin: originLocation,
      destination: destinationLocation,
      waypoints: waypointLocations,
      totalDistance: `${distanceKm} km`,
      totalDuration: `${durationHours}h ${durationMinutes}m`,
      googleMapsUrl: generateGoogleMapsUrl(originLocation, destinationLocation, waypointLocations),
    };
  }

  async function getDistanceMatrix(origins: Location[], destinations: Location[]): Promise<any> {
    try {
      const response = await client.distancematrix({
        params: {
          origins: origins.map(loc => `${loc.lat},${loc.lng}`),
          destinations: destinations.map(loc => `${loc.lat},${loc.lng}`),
          mode: "driving" as any,
          key: process.env.GOOGLE_MAPS_API_KEY!,
        },
      });

      return response.data;
    } catch (error) {
      throw new Error(`Failed to get distance matrix: ${error}`);
    }
  }

  async function calculateRouteTime(route: Location[]): Promise<number> {
    if (route.length < 2) return 0;

    let totalTime = 0;

    for (let i = 0; i < route.length - 1; i++) {
      try {
        const response = await client.directions({
          params: {
            origin: `${route[i].lat},${route[i].lng}`,
            destination: `${route[i + 1].lat},${route[i + 1].lng}`,
            mode: "driving" as any,
            key: process.env.GOOGLE_MAPS_API_KEY!,
          },
        });

        if (response.data.routes.length > 0) {
          const leg = response.data.routes[0].legs[0];
          totalTime += leg.duration.value;
        }
      } catch (error) {
        console.error(
          `Error calculating time between ${route[i].address} and ${route[i + 1].address}:`,
          error
        );
        totalTime += 3600;
      }
    }

    return totalTime;
  }

  function generatePermutations<T>(arr: T[]): T[][] {
    if (arr.length <= 1) return [arr];

    const result: T[][] = [];

    for (let i = 0; i < arr.length; i++) {
      const current = arr[i];
      const remaining = [...arr.slice(0, i), ...arr.slice(i + 1)];
      const perms = generatePermutations(remaining);

      for (const perm of perms) {
        result.push([current, ...perm]);
      }
    }

    return result;
  }

  async function findOptimalRoute(
    origin: Location,
    destination: Location,
    waypoints: Location[],
    maxPermutations: number = 100
  ) {
    const allPoints = [origin, ...waypoints, destination];
    const waypointPermutations = generatePermutations(waypoints);

    const limitedPermutations = waypointPermutations.slice(
      0,
      Math.min(maxPermutations, waypointPermutations.length)
    );

    console.error(`Testing ${limitedPermutations.length} route permutations...`);

    const routeResults: Array<{ route: Location[]; time: number }> = [];

    for (const waypointPerm of limitedPermutations) {
      const route = [origin, ...waypointPerm, destination];
      const time = await calculateRouteTime(route);

      routeResults.push({
        route,
        time,
      });
    }

    routeResults.sort((a, b) => a.time - b.time);

    return {
      optimalRoute: routeResults[0].route,
      totalTime: routeResults[0].time,
      allRoutes: routeResults,
    };
  }

  async function optimizeRoute(args: {
    origin: string;
    destination: string;
    waypoints: string[];
    maxPermutations?: number;
  }): Promise<OptimizedTripPlan> {
    const { origin, destination, waypoints = [], maxPermutations = 100 } = args;

    console.error(`Starting route optimization for ${waypoints.length} waypoints...`);

    const originLocation = await findLocation(origin);
    const destinationLocation = await findLocation(destination);

    const waypointLocations: Location[] = [];
    for (const wp of waypoints) {
      const location = await findLocation(wp);
      waypointLocations.push(location);
    }

    const optimizationResult = await findOptimalRoute(
      originLocation,
      destinationLocation,
      waypointLocations,
      maxPermutations
    );

    const optimalWaypoints: Waypoint[] = optimizationResult.optimalRoute
      .slice(1, -1)
      .map(location => ({
        location,
        stopover: true,
      }));

    let totalDistance = 0;
    for (let i = 0; i < optimizationResult.optimalRoute.length - 1; i++) {
      const response = await client.directions({
        params: {
          origin: `${optimizationResult.optimalRoute[i].lat},${optimizationResult.optimalRoute[i].lng}`,
          destination: `${optimizationResult.optimalRoute[i + 1].lat},${optimizationResult.optimalRoute[i + 1].lng}`,
          mode: "driving" as any,
          key: process.env.GOOGLE_MAPS_API_KEY!,
        },
      });

      if (response.data.routes.length > 0) {
        const leg = response.data.routes[0].legs[0];
        totalDistance += leg.distance.value;
      }
    }

    const distanceKm = (totalDistance / 1000).toFixed(1);
    const durationHours = Math.floor(optimizationResult.totalTime / 3600);
    const durationMinutes = Math.floor((optimizationResult.totalTime % 3600) / 60);

    return {
      origin: originLocation,
      destination: destinationLocation,
      waypoints: optimalWaypoints,
      totalDistance: `${distanceKm} km`,
      totalDuration: `${durationHours}h ${durationMinutes}m`,
      googleMapsUrl: generateGoogleMapsUrl(originLocation, destinationLocation, optimalWaypoints),
      optimization: {
        permutationsTested: optimizationResult.allRoutes.length,
        totalPermutations: Math.min(maxPermutations, generatePermutations(waypointLocations).length),
        timeSavings:
          optimizationResult.allRoutes.length > 1
            ? `${Math.round(
                (optimizationResult.allRoutes[optimizationResult.allRoutes.length - 1].time -
                  optimizationResult.totalTime) /
                  60
              )} minutes saved vs worst route`
            : "No alternative routes to compare",
        routeOrder: optimizationResult.optimalRoute.map(loc => loc.address),
      },
    };
  }

  return {
    findLocation,
    findPreciseLocation,
    generateGoogleMapsUrl,
    planTrip,
    planTripWithDistanceConstraints,
    optimizeRoute,
  };
}
