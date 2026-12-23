import type { ChannelView } from '@ping/shared';

/**
 * What a Thread's screens say about its Channel. The router hands it to them, because one
 * feature never imports another; undefined until the Channel has loaded.
 */
export type ThreadChannel = Pick<ChannelView, 'name' | 'visibility'>;
