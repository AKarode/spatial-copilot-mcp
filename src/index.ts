#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { Client } from "@googlemaps/google-maps-services-js";
import dotenv from "dotenv";
import {
  createTripPlanner,
  TripPlan,
  OptimizedTripPlan,
  PreciseLocation,
} from "./tripPlanner.js";

dotenv.config();

const server = new Server({
  name: "spatial-copilot-mcp",
  version: "1.0.0",
});

// Initialize Google Maps client
const googleMapsClient = new Client({});
const tripPlanner = createTripPlanner(googleMapsClient);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "find_location",
        description: "Find the coordinates and formatted address for a location",
        inputSchema: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: "Location query (e.g., 'New York, NY', 'Times Square')",
            },
          },
          required: ["query"],
        },
      },
      {
        name: "plan_trip",
        description: "Plan a trip with multiple waypoints and generate a Google Maps link",
        inputSchema: {
          type: "object",
          properties: {
            origin: {
              type: "string",
              description: "Starting location (e.g., 'New York, NY')",
            },
            destination: {
              type: "string",
              description: "Final destination (e.g., 'Los Angeles, CA')",
            },
            waypoints: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  location: {
                    type: "string",
                    description: "Location to visit (e.g., 'Chicago, IL')",
                  },
                  stopover: {
                    type: "boolean",
                    description: "Whether to stop at this location (default: true)",
                    default: true,
                  },
                },
                required: ["location"],
              },
              description: "Optional waypoints to visit along the route",
            },
            optimize: {
              type: "boolean",
              description: "Whether to optimize the route order (default: true)",
              default: true,
            },
          },
          required: ["origin", "destination"],
        },
      },
      {
        name: "plan_trip_with_distance_constraints",
        description: "Plan a trip with specific distance-based waypoint placement",
        inputSchema: {
          type: "object",
          properties: {
            origin: {
              type: "string",
              description: "Starting location",
            },
            destination: {
              type: "string",
              description: "Final destination",
            },
            waypoints: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  location: {
                    type: "string",
                    description: "Location to visit",
                  },
                  distanceFromOrigin: {
                    type: "number",
                    description:
                      "Approximate distance from origin in miles where this waypoint should be placed",
                  },
                  stopover: {
                    type: "boolean",
                    description: "Whether to stop at this location",
                    default: true,
                  },
                },
                required: ["location", "distanceFromOrigin"],
              },
            },
          },
          required: ["origin", "destination"],
        },
      },
      {
        name: "find_precise_location",
        description:
          "Find the exact coordinates and address for a specific business or place (e.g., 'Taco Bell', 'Starbucks', 'Walmart')",
        inputSchema: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description:
                "Specific business or place name (e.g., 'Taco Bell', 'Starbucks Downtown', 'Walmart Supercenter')",
            },
            location: {
              type: "string",
              description: "Optional: General area to search in (e.g., 'New York, NY', 'Los Angeles')",
            },
          },
          required: ["query"],
        },
      },
      {
        name: "optimize_route",
        description:
          "Find the optimal route with the shortest total travel time by calculating all possible permutations of waypoints",
        inputSchema: {
          type: "object",
          properties: {
            origin: {
              type: "string",
              description: "Starting location (e.g., 'New York, NY')",
            },
            destination: {
              type: "string",
              description: "Final destination (e.g., 'Los Angeles, CA')",
            },
            waypoints: {
              type: "array",
              items: {
                type: "string",
                description: "Location to visit (e.g., 'Chicago, IL', 'Taco Bell Denver')",
              },
              description: "List of waypoints to visit (will be optimized for shortest total travel time)",
            },
            maxPermutations: {
              type: "number",
              description: "Maximum number of route permutations to test (default: 100, max: 1000)",
              default: 100,
            },
          },
          required: ["origin", "destination", "waypoints"],
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  if (name === "find_location") {
    const { query } = args as { query: string };

    try {
      const location = await tripPlanner.findLocation(query);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(location, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error: ${error}`,
          },
        ],
        isError: true,
      };
    }
  }

  if (name === "find_precise_location") {
    const { query, location: area } = args as { query: string; location?: string };

    try {
      const result: PreciseLocation = await tripPlanner.findPreciseLocation(query, area);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error finding precise location: ${error}`,
          },
        ],
        isError: true,
      };
    }
  }

  if (name === "plan_trip") {
    const { origin, destination, waypoints = [], optimize = true } = args as {
      origin: string;
      destination: string;
      waypoints?: Array<{ location: string; stopover?: boolean }>;
      optimize?: boolean;
    };

    try {
      const tripPlan: TripPlan = await tripPlanner.planTrip({
        origin,
        destination,
        waypoints,
        optimize,
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(tripPlan, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error planning trip: ${error}`,
          },
        ],
        isError: true,
      };
    }
  }

  if (name === "plan_trip_with_distance_constraints") {
    const { origin, destination, waypoints = [] } = args as {
      origin: string;
      destination: string;
      waypoints: Array<{ location: string; distanceFromOrigin: number; stopover?: boolean }>;
    };

    try {
      const tripPlan: TripPlan = await tripPlanner.planTripWithDistanceConstraints({
        origin,
        destination,
        waypoints,
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(tripPlan, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error planning trip with distance constraints: ${error}`,
          },
        ],
        isError: true,
      };
    }
  }

  if (name === "optimize_route") {
    const { origin, destination, waypoints = [], maxPermutations = 100 } = args as {
      origin: string;
      destination: string;
      waypoints: string[];
      maxPermutations?: number;
    };

    try {
      const optimizedTripPlan: OptimizedTripPlan = await tripPlanner.optimizeRoute({
        origin,
        destination,
        waypoints,
        maxPermutations,
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(optimizedTripPlan, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error optimizing route: ${error}`,
          },
        ],
        isError: true,
      };
    }
  }

  throw new Error(`Unknown tool: ${name}`);
});

const transport = new StdioServerTransport();
await server.connect(transport);

console.error("Spatial Copilot MCP server started");
