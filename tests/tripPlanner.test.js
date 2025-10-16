import { jest } from "@jest/globals";

const coordinates = {
  Origin: { lat: 1, lng: 1 },
  Destination: { lat: 9, lng: 9 },
  "Waypoint A": { lat: 2, lng: 2 },
  "Waypoint B": { lat: 3, lng: 3 },
};

function buildMockClient() {
  const findPlaceFromText = jest.fn().mockResolvedValue({
    data: { candidates: [] },
  });

  const geocode = jest.fn(({ params }) => {
    const location = coordinates[params.address];

    if (!location) {
      throw new Error(`Unexpected geocode lookup for ${params.address}`);
    }

    return Promise.resolve({
      data: {
        results: [
          {
            formatted_address: `${params.address} formatted`,
            geometry: { location },
          },
        ],
      },
    });
  });

  const legs = [
    { distance: { value: 1000 }, duration: { value: 600 } },
    { distance: { value: 2000 }, duration: { value: 1200 } },
    { distance: { value: 1500 }, duration: { value: 900 } },
  ];

  const directions = jest.fn(({ params }) => {
    const waypointArray = params.waypoints || [];
    const includesOptimize = params.optimize === true;

    return Promise.resolve({
      data: {
        routes: [
          {
            legs,
            waypoint_order: includesOptimize ? [1, 0] : [],
          },
        ],
      },
    });
  });

  const distancematrix = jest.fn();

  return { findPlaceFromText, geocode, directions, distancematrix };
}

describe("planTrip", () => {
  test("uses optimized waypoint order when provided by Google Directions", async () => {
    const mockClient = buildMockClient();
    const { createTripPlanner } = await import("../dist/tripPlanner.js");
    const planner = createTripPlanner(mockClient);

    const tripPlan = await planner.planTrip({
      origin: "Origin",
      destination: "Destination",
      waypoints: [{ location: "Waypoint A" }, { location: "Waypoint B" }],
      optimize: true,
    });

    expect(tripPlan.waypoints.map(wp => wp.location.address)).toEqual([
      "Waypoint B formatted",
      "Waypoint A formatted",
    ]);

    const url = new URL(tripPlan.googleMapsUrl);
    expect(url.searchParams.get("waypoints")).toBe("3,3|2,2");
    expect(url.searchParams.get("optimize")).toBe("true");
    expect(tripPlan.totalDistance).toBe("4.5 km");
    expect(tripPlan.totalDuration).toBe("0h 45m");
    expect(mockClient.directions).toHaveBeenCalledTimes(1);
  });

  test("keeps supplied waypoint order when optimization is disabled", async () => {
    const mockClient = buildMockClient();
    const { createTripPlanner } = await import("../dist/tripPlanner.js");
    const planner = createTripPlanner(mockClient);

    const tripPlan = await planner.planTrip({
      origin: "Origin",
      destination: "Destination",
      waypoints: [{ location: "Waypoint A" }, { location: "Waypoint B" }],
      optimize: false,
    });

    expect(tripPlan.waypoints.map(wp => wp.location.address)).toEqual([
      "Waypoint A formatted",
      "Waypoint B formatted",
    ]);

    const url = new URL(tripPlan.googleMapsUrl);
    expect(url.searchParams.get("waypoints")).toBe("2,2|3,3");
    expect(mockClient.directions).toHaveBeenCalledTimes(1);
  });
});
