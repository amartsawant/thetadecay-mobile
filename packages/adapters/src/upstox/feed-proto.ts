// Decodes Upstox's binary V3 feed messages (protobuf) into plain objects.
import protobuf from 'protobufjs';
import { FEED_PROTO } from './feed-proto-text';

let feedResponse: protobuf.Type | undefined;

function feedResponseType(): protobuf.Type {
  if (feedResponse) return feedResponse;
  const root = new protobuf.Root();
  // The proto imports google/protobuf/wrappers.proto; protobufjs ships it as a common file.
  const wrappers = protobuf.common.get('google/protobuf/wrappers.proto');
  if (wrappers?.nested) root.addJSON(wrappers.nested);
  protobuf.parse(FEED_PROTO, root, { keepCase: true });
  feedResponse = root.lookupType('com.upstox.marketdatafeederv3udapi.rpc.proto.FeedResponse');
  return feedResponse;
}

type Ltpc = { ltp?: number; ltt?: number; cp?: number };
export type RawFeed = {
  ltpc?: Ltpc;
  fullFeed?: { marketFF?: { ltpc?: Ltpc }; indexFF?: { ltpc?: Ltpc } };
  firstLevelWithGreeks?: { ltpc?: Ltpc };
};
export type RawFeedResponse = {
  type?: string;
  feeds?: Record<string, RawFeed>;
  currentTs?: number;
  marketInfo?: { segmentStatus?: Record<string, string> };
};

export function decodeFeedResponse(buffer: Uint8Array): RawFeedResponse {
  const type = feedResponseType();
  const message = type.decode(buffer);
  return type.toObject(message, { longs: Number, enums: String, oneofs: false }) as RawFeedResponse;
}

/** Test helper: builds a binary message from a plain object, as Upstox would send it. */
export function encodeFeedResponse(value: Record<string, unknown>): Uint8Array {
  const type = feedResponseType();
  return type.encode(type.fromObject(value)).finish();
}
