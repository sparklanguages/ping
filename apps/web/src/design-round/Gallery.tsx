// THROWAWAY (#243): every variant on one page, at /design, to check them side by side.

import { StartThreadButton } from '#/features/thread/StartThreadDialog';
import { BarExplained, BarJoinByName, BarSideBySide } from './ChannelBarVariants';
import { SpaceBox, SpaceLine } from './ComposerSpaceVariants';
import { CHANNELS } from './fake-data';
import { MentionAsk, MentionRows } from './MentionDialogVariants';
import { MentionIcon, MentionPill } from './OutsideIconVariants';
import { SharedCards, SharedSlim, SharedTable } from './SharedThreadsVariants';
import { DialogStage, IconStage, SpaceStage } from './Sitting2';
import { ShareAvatars, ShareLine, ShareText } from './ThreadHeaderVariants';

const id = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
const THREADS = [201, 204, 206, 208].map(id);

export function DesignGallery() {
  const channels = CHANNELS.filter((c) => !c.isMember);
  return (
    <div className="min-h-0 flex-1 space-y-8 overflow-auto px-4 py-4">
      <div id="dialog-1">
        <DialogStage Dialog={MentionAsk} />
      </div>
      <div id="dialog-2">
        <DialogStage Dialog={MentionRows} />
      </div>
      <div id="icon-1">
        <IconStage Mention={MentionIcon} threadId={id(204)} />
      </div>
      <div id="icon-2">
        <IconStage Mention={MentionPill} threadId={id(207)} />
      </div>
      <div id="space-1">
        <SpaceStage Space={SpaceLine} />
      </div>
      <div id="space-2">
        <SpaceStage Space={SpaceBox} />
      </div>
      {[BarSideBySide, BarJoinByName, BarExplained].map((Bar) => (
        <div key={Bar.name} className="space-y-3">
          {channels.map((c) => (
            <div
              key={c.id}
              className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b bg-background p-3"
            >
              <Bar channel={c} startThread={<StartThreadButton channelId={c.id} />} />
            </div>
          ))}
        </div>
      ))}
      {[ShareAvatars, ShareLine, ShareText].map((Share) => (
        <div key={Share.name} className="max-w-[480px] space-y-3">
          {THREADS.map((t) => (
            <div key={t} className="flex flex-wrap border-b bg-background p-3">
              <Share threadId={t} />
            </div>
          ))}
        </div>
      ))}
      {[SharedCards, SharedSlim, SharedTable].map((Screen) => (
        <div key={Screen.name} className="relative px-4 py-4 md:px-6">
          <Screen />
        </div>
      ))}
    </div>
  );
}
