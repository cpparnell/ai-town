import Button from './Button';
import { toast } from 'react-toastify';
import interactImg from '../../../assets/interact.svg';
import { useConvex, useMutation, useQuery } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import { ConvexError } from 'convex/values';
import { Id } from '../../../convex/_generated/dataModel';
import { useCallback, useRef, useState } from 'react';
import { waitForInput } from '../../hooks/sendInput';
import { useServerGame } from '../../hooks/serverGame';
import ReactModal from 'react-modal';

export default function InteractButton() {
  const worldStatus = useQuery(api.world.defaultWorldStatus);
  const worldId = worldStatus?.worldId;
  const game = useServerGame(worldId);
  const humanTokenIdentifier = useQuery(api.world.userStatus, worldId ? { worldId } : 'skip');
  const userPlayerId =
    game && [...game.world.players.values()].find((p) => p.human === humanTokenIdentifier)?.id;
  const join = useMutation(api.world.joinWorld);
  const leave = useMutation(api.world.leaveWorld);
  const isPlaying = !!userPlayerId;

  const [showModal, setShowModal] = useState(false);
  const [playerName, setPlayerName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const convex = useConvex();
  const joinInput = useCallback(
    async (worldId: Id<'worlds'>, name: string) => {
      let inputId;
      try {
        inputId = await join({ worldId, name });
      } catch (e: any) {
        if (e instanceof ConvexError) {
          toast.error(e.data);
          return;
        }
        throw e;
      }
      try {
        await waitForInput(convex, inputId);
      } catch (e: any) {
        toast.error(e.message);
      }
    },
    [convex, join],
  );

  const handleJoin = async () => {
    if (!worldId) return;
    setShowModal(false);
    await joinInput(worldId, playerName);
    setPlayerName('');
  };

  const joinOrLeaveGame = () => {
    if (!worldId || game === undefined) return;
    if (isPlaying) {
      console.log(`Leaving game for player ${userPlayerId}`);
      void leave({ worldId });
    } else {
      setShowModal(true);
    }
  };

  return (
    <>
      <ReactModal
        isOpen={showModal}
        onRequestClose={() => setShowModal(false)}
        onAfterOpen={() => inputRef.current?.focus()}
        style={modalStyles}
        contentLabel="Enter your name"
        ariaHideApp={false}
      >
        <div className="font-body text-white">
          <h2 className="text-center text-3xl font-bold font-display mb-4">Join AI Town</h2>
          <p className="mb-4 text-center text-lg">What's your name?</p>
          <input
            ref={inputRef}
            type="text"
            className="w-full p-2 text-black text-lg rounded mb-4"
            placeholder="Enter your name"
            maxLength={32}
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleJoin();
              if (e.key === 'Escape') setShowModal(false);
            }}
          />
          <div className="flex gap-3 justify-center">
            <button
              className="button bg-clay-700 text-white px-6 py-2 text-xl shadow-solid pointer-events-auto cursor-pointer"
              onClick={() => void handleJoin()}
            >
              Join
            </button>
            <button
              className="button bg-brown-700 text-white px-6 py-2 text-xl shadow-solid pointer-events-auto cursor-pointer"
              onClick={() => setShowModal(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      </ReactModal>
      <Button imgUrl={interactImg} onClick={joinOrLeaveGame}>
        {isPlaying ? 'Leave' : 'Interact'}
      </Button>
    </>
  );
}

const modalStyles = {
  overlay: {
    backgroundColor: 'rgb(0, 0, 0, 75%)',
    zIndex: 12,
  },
  content: {
    top: '50%',
    left: '50%',
    right: 'auto',
    bottom: 'auto',
    marginRight: '-50%',
    transform: 'translate(-50%, -50%)',
    width: '360px',
    border: '10px solid rgb(23, 20, 33)',
    borderRadius: '0',
    background: 'rgb(35, 38, 58)',
    color: 'white',
    fontFamily: '"Upheaval Pro", "sans-serif"',
  },
};
