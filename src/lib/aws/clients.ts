import "server-only";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { EventBridgeClient } from "@aws-sdk/client-eventbridge";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { getAwsClientConfig } from "@/lib/aws/config";

let cachedDocClient: DynamoDBDocumentClient | null = null;
let cachedEbClient: EventBridgeClient | null = null;

export function getDynamoDocClient(): DynamoDBDocumentClient {
  if (!cachedDocClient) {
    const raw = new DynamoDBClient(getAwsClientConfig());
    cachedDocClient = DynamoDBDocumentClient.from(raw, {
      marshallOptions: {
        removeUndefinedValues: true,
      },
    });
  }
  return cachedDocClient;
}

export function getEventBridgeClient(): EventBridgeClient {
  if (!cachedEbClient) {
    cachedEbClient = new EventBridgeClient(getAwsClientConfig());
  }
  return cachedEbClient;
}
