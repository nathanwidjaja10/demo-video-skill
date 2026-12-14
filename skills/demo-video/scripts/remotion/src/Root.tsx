import { CalculateMetadataFunction, Composition } from 'remotion';
import { DemoWrap, DemoWrapProps, FPS, totalFrames } from './DemoWrap';

const calculateMetadata: CalculateMetadataFunction<DemoWrapProps> = ({ props }) => ({
  durationInFrames: totalFrames(props),
});

// Defaults only matter for Remotion Studio; wrap.sh always passes a props JSON (see props.example.json).
const defaults: DemoWrapProps = {
  src: 'video.mp4',
  durationSec: 30,
  kicker: 'PRODUCT TUTORIAL',
  title: 'Getting started with Taskboard',
  subtitle: 'Add tasks, move them along, and track progress',
  chapters: [{ label: 'The board' }, { label: 'New task' }, { label: 'Settings' }],
  outroTitle: 'That is it',
  outroPoints: ['Create tasks from New task', 'Move cards with the arrow', 'Switch to dark mode in Settings'],
  footer: 'Taskboard',
  brand: { name: 'Taskboard', accent: '#f59e0b', background: ['#4f46e5', '#2b2f9e', '#0e1424'] },
};

export const RemotionRoot: React.FC = () => (
  <Composition
    id="DemoWrap"
    component={DemoWrap}
    durationInFrames={totalFrames(defaults)}
    fps={FPS}
    width={1920}
    height={1080}
    defaultProps={defaults}
    calculateMetadata={calculateMetadata}
  />
);
