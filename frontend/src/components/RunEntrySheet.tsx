import { useState, useRef, useEffect, useId } from 'react';
import type { ReactNode, RefObject } from 'react';
import { clsx } from 'clsx';
import { useQuery } from '@tanstack/react-query';
import type {
  SessionRaceInfo,
  CreateRunRequest,
  DrinkType,
} from '../api/types';
import { createRun, getRunDefaults } from '../api/runs';
import { parseTimeFields } from '../utils/time';
import {
  useDrinkTypes,
  useCharacters,
  useBodies,
  useWheels,
  useGliders,
} from '../hooks/useGameData';
import { DrinkTypeSelector } from './DrinkTypeSelector';
import { RaceSetupPicker } from './RaceSetupPicker';
import { useModalA11y } from '../hooks/useModalA11y';

type TimeFields = {
  m: string;
  ss: string;
  mmm: string;
};

const emptyTime: TimeFields = { m: '', ss: '', mmm: '' };

type RunEntrySheetProps = {
  race: SessionRaceInfo;
  onClose: () => void;
  onSubmitted: () => void;
};

export function RunEntrySheet({
  race,
  onClose,
  onSubmitted,
}: RunEntrySheetProps) {
  const [totalTime, setTotalTime] = useState(emptyTime);
  const [lap1, setLap1] = useState(emptyTime);
  const [lap2, setLap2] = useState(emptyTime);
  const [lap3, setLap3] = useState(emptyTime);

  // Only the user's explicit picks live in state; the pre-fill defaults come
  // from the query below and are layered in via `picked ?? default` so we never
  // copy server data into state with a setState-in-effect (react.md § 6).
  const [pickedDrinkTypeId, setPickedDrinkTypeId] = useState<string | null>(
    null,
  );
  const [drinkType, setDrinkType] = useState<DrinkType | null>(null);
  const [pickedCharacterId, setPickedCharacterId] = useState<number | null>(
    null,
  );
  const [pickedBodyId, setPickedBodyId] = useState<number | null>(null);
  const [pickedWheelId, setPickedWheelId] = useState<number | null>(null);
  const [pickedGliderId, setPickedGliderId] = useState<number | null>(null);

  const [dq, setDq] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalMmmRef = useRef<HTMLInputElement>(null);
  const lap1MRef = useRef<HTMLInputElement>(null);
  const lap1MmmRef = useRef<HTMLInputElement>(null);
  const lap2MRef = useRef<HTMLInputElement>(null);
  const lap2MmmRef = useRef<HTMLInputElement>(null);
  const lap3MRef = useRef<HTMLInputElement>(null);

  const [showDrinkPicker, setShowDrinkPicker] = useState(false);
  const [showSetupPicker, setShowSetupPicker] = useState(false);
  // The sheet control that opened the active sub-picker, captured at click time.
  // Opening a picker flips the sheet to `inert`, which blurs the trigger before
  // the picker could read document.activeElement — so we hand the element to the
  // picker explicitly and it restores focus there on close.
  const subPickerTriggerRef = useRef<HTMLElement | null>(null);

  // A full-screen sub-picker (drink or race setup) owns the screen while open.
  // The sheet behind is made `inert` and its focus trap suspended so focus and
  // screen-reader navigation stay inside the open picker (react.md § 10).
  const subPickerOpen = showDrinkPicker || showSetupPicker;

  // Trap focus / close-on-Escape / restore-focus for the sheet (react.md § 10).
  // The trap suspends while a sub-picker is open so it doesn't fight the picker
  // for focus; each picker runs its own useModalA11y (see SubPickerOverlay).
  const dialogRef = useModalA11y(onClose, !subPickerOpen);

  // Load game data for resolving default names
  const { items: drinkTypes } = useDrinkTypes();
  const { items: characters } = useCharacters();
  const { items: bodies } = useBodies();
  const { items: wheels } = useWheels();
  const { items: gliders } = useGliders();

  // Fetch the pre-fill defaults via TanStack Query (PR-C2). `getRunDefaults`
  // returns a `Result` rather than throwing, so the Result is the query's data
  // and we keep the `result.ok` branch — degrade-to-blank on a failure, same
  // end state as the old hardcoded `source: 'none'` fallback. `refetchOnMount:
  // 'always'` makes each sheet open fetch fresh defaults (so the run you just
  // submitted feeds the next one); `refetchOnWindowFocus: false` keeps a
  // background refocus from changing the defaults mid-edit.
  const { data: defaultsResult } = useQuery({
    queryKey: ['run-defaults'],
    queryFn: ({ signal }) => getRunDefaults(signal),
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });

  // The effective field values: the user's explicit pick wins, otherwise the
  // server default, otherwise blank. No effect copies defaults into state.
  const defaults = defaultsResult?.ok ? defaultsResult.value : null;
  const drinkTypeId = pickedDrinkTypeId ?? defaults?.drink_type_id ?? null;
  const characterId = pickedCharacterId ?? defaults?.character_id ?? null;
  const bodyId = pickedBodyId ?? defaults?.body_id ?? null;
  const wheelId = pickedWheelId ?? defaults?.wheel_id ?? null;
  const gliderId = pickedGliderId ?? defaults?.glider_id ?? null;
  const defaultsSource = !defaults
    ? ''
    : defaults.source === 'previous_run'
      ? 'From your last run'
      : defaults.source === 'preferences'
        ? 'From your preferences'
        : '';

  // Derive drink type object from ID + loaded data (or explicit user pick)
  const resolvedDrinkType =
    drinkType ??
    (drinkTypeId && drinkTypes.length > 0
      ? (drinkTypes.find((dt) => dt.id === drinkTypeId) ?? null)
      : null);

  // Derive setup summary from IDs + loaded game data
  const setupSummary = ((): string => {
    if (
      !characterId ||
      !characters.length ||
      !bodies.length ||
      !wheels.length ||
      !gliders.length
    )
      return '';
    const parts = [
      characters.find((c) => c.id === characterId)?.name,
      bodies.find((b) => b.id === bodyId)?.name,
      wheels.find((w) => w.id === wheelId)?.name,
      gliders.find((g) => g.id === gliderId)?.name,
    ].filter(Boolean);
    return parts.length === 4 ? parts.join(' \u00B7 ') : '';
  })();

  const parsedTotal = parseTimeFields(totalTime.m, totalTime.ss, totalTime.mmm);
  const parsedLap1 = parseTimeFields(lap1.m, lap1.ss, lap1.mmm);
  const parsedLap2 = parseTimeFields(lap2.m, lap2.ss, lap2.mmm);
  const parsedLap3 = parseTimeFields(lap3.m, lap3.ss, lap3.mmm);

  const allTimesFilled =
    parsedTotal !== null &&
    parsedLap1 !== null &&
    parsedLap2 !== null &&
    parsedLap3 !== null;
  const hasSetup =
    characterId !== null &&
    bodyId !== null &&
    wheelId !== null &&
    gliderId !== null;
  const canSubmit =
    allTimesFilled && drinkTypeId !== null && hasSetup && !submitting;

  // Lap sum warning
  const lapSum =
    parsedLap1 !== null && parsedLap2 !== null && parsedLap3 !== null
      ? parsedLap1 + parsedLap2 + parsedLap3
      : null;
  const sumDiff =
    lapSum !== null && parsedTotal !== null
      ? Math.abs(lapSum - parsedTotal)
      : null;
  const showSumWarning = sumDiff !== null && sumDiff > 0;

  const handleSubmit = async () => {
    // `canSubmit` is an aliased-condition guard: it's only true when every
    // time, drink, and setup value is non-null (see its definition above), so
    // this one check narrows them all to non-null for the request body below.
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const body: CreateRunRequest = {
        session_race_id: race.id,
        track_time: parsedTotal,
        lap1_time: parsedLap1,
        lap2_time: parsedLap2,
        lap3_time: parsedLap3,
        character_id: characterId,
        body_id: bodyId,
        wheel_id: wheelId,
        glider_id: gliderId,
        drink_type_id: drinkTypeId,
        disqualified: dq,
      };
      await createRun(body);
      onSubmitted();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to submit run');
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex flex-col justify-end">
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        inert={subPickerOpen}
        onClick={onClose}
        className="absolute inset-0 bg-black/40"
      />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Log your run"
        inert={subPickerOpen}
        className="relative bg-white rounded-t-2xl shadow-2xl flex flex-col max-h-[92%]"
      >
        <div className="flex justify-center pt-2.5 pb-1">
          <div className="w-9 h-1 bg-gray-300 rounded-full" />
        </div>

        <div className="overflow-y-auto px-4 pb-8 flex-1">
          {/* Track header */}
          <div className="flex items-center gap-3 mb-5 mt-1">
            <img
              src={`/${race.image_path}`}
              alt={race.track_name}
              className="w-10 h-10 rounded-lg object-contain bg-gray-100 flex-shrink-0"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <div>
              <div className="font-semibold text-gray-900 text-[14px]">
                {race.track_name}
              </div>
              <div className="text-[12px] text-gray-500">
                {race.cup_name} &middot; Race {race.race_number}
              </div>
            </div>
          </div>

          {/* Total Time */}
          <div className="mb-4">
            <span className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-2">
              Total Time
            </span>
            <TimeInputGroup
              groupLabel="Total time"
              fields={totalTime}
              setFields={setTotalTime}
              large
              mmmRef={totalMmmRef}
              onComplete={() => lap1MRef.current?.focus()}
            />
          </div>

          {/* Lap Times */}
          <div className="mb-5">
            <span className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-2">
              Lap Times
            </span>
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-gray-400 w-6 text-right">
                  L1
                </span>
                <div className="flex-1">
                  <TimeInputGroup
                    groupLabel="Lap 1"
                    fields={lap1}
                    setFields={setLap1}
                    mRef={lap1MRef}
                    mmmRef={lap1MmmRef}
                    onComplete={() => lap2MRef.current?.focus()}
                    onBackspace={() => totalMmmRef.current?.focus()}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-gray-400 w-6 text-right">
                  L2
                </span>
                <div className="flex-1">
                  <TimeInputGroup
                    groupLabel="Lap 2"
                    fields={lap2}
                    setFields={setLap2}
                    mRef={lap2MRef}
                    mmmRef={lap2MmmRef}
                    onComplete={() => lap3MRef.current?.focus()}
                    onBackspace={() => lap1MmmRef.current?.focus()}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-gray-400 w-6 text-right">
                  L3
                </span>
                <div className="flex-1">
                  <TimeInputGroup
                    groupLabel="Lap 3"
                    fields={lap3}
                    setFields={setLap3}
                    mRef={lap3MRef}
                    onBackspace={() => lap2MmmRef.current?.focus()}
                  />
                </div>
              </div>
            </div>
            {showSumWarning && (
              <p className="text-[10px] text-amber-600 mt-1.5 text-center">
                Lap times don&apos;t add up to total (off by{' '}
                {(sumDiff / 1000).toFixed(3)}s)
              </p>
            )}
            {!showSumWarning && allTimesFilled && (
              <p className="text-[10px] text-gray-400 mt-1.5 text-center">
                Lap times should add up to total time
              </p>
            )}
          </div>

          {/* Drink */}
          <div className="mb-4">
            <span className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-2">
              Drink
            </span>
            <button
              onClick={(e) => {
                subPickerTriggerRef.current = e.currentTarget;
                setShowDrinkPicker(true);
              }}
              className="w-full flex items-center justify-between px-3.5 min-h-[48px] bg-gray-50 border border-gray-200 rounded-xl text-left"
            >
              {resolvedDrinkType ? (
                <div className="flex items-center gap-2.5">
                  <span className="text-base">
                    {resolvedDrinkType.alcoholic
                      ? '\uD83C\uDF7A'
                      : '\uD83E\uDDCA'}
                  </span>
                  <span className="text-[14px] font-medium text-gray-800">
                    {resolvedDrinkType.name}
                  </span>
                </div>
              ) : drinkTypeId ? (
                <span className="text-[14px] text-gray-500">Loading...</span>
              ) : (
                <span className="text-[14px] text-gray-400">Select drink</span>
              )}
              <span className="text-gray-400 text-[12px]">Change</span>
            </button>
            {defaultsSource && (
              <p className="text-[10px] text-gray-400 mt-1 px-1">
                {defaultsSource}
              </p>
            )}
          </div>

          {/* Race Setup */}
          <div className="mb-4">
            <span className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-2">
              Race Setup
            </span>
            <button
              onClick={(e) => {
                subPickerTriggerRef.current = e.currentTarget;
                setShowSetupPicker(true);
              }}
              className="w-full flex items-center justify-between px-3.5 min-h-[48px] bg-gray-50 border border-gray-200 rounded-xl text-left"
            >
              {hasSetup ? (
                <span className="text-[13px] font-medium text-gray-800">
                  {setupSummary || 'Setup selected'}
                </span>
              ) : (
                <span className="text-[14px] text-gray-400">
                  Select race setup
                </span>
              )}
              <span className="text-gray-400 text-[12px]">Edit</span>
            </button>
            {defaultsSource && (
              <p className="text-[10px] text-gray-400 mt-1 px-1">
                {defaultsSource}
              </p>
            )}
          </div>

          {/* DQ */}
          <div className="mb-6">
            <span className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-2">
              Didn&apos;t finish drink?
            </span>
            <SlideToConfirm
              key={dq ? 'dq' : 'no-dq'}
              confirmed={dq}
              onConfirm={() => {
                setDq(true);
              }}
              onReset={() => {
                setDq(false);
              }}
            />
          </div>

          {error && (
            <p className="text-xs text-danger text-center mb-3">{error}</p>
          )}

          <button
            onClick={() => {
              void handleSubmit();
            }}
            disabled={!canSubmit}
            className="w-full py-4 bg-brand-primary-strong text-white font-semibold rounded-2xl text-[15px] shadow-sm active:scale-[0.98] transition-transform disabled:opacity-50 disabled:active:scale-100"
          >
            {submitting ? 'Submitting...' : 'Submit Run'}
          </button>
        </div>
      </div>

      {showDrinkPicker && (
        <SubPickerOverlay
          title="Select Drink"
          onClose={() => {
            setShowDrinkPicker(false);
          }}
          triggerRef={subPickerTriggerRef}
        >
          <DrinkTypeSelector
            selectedId={drinkTypeId}
            onSelect={(dt: DrinkType) => {
              setPickedDrinkTypeId(dt.id);
              setDrinkType(dt);
              setShowDrinkPicker(false);
            }}
          />
        </SubPickerOverlay>
      )}

      {showSetupPicker && (
        <SubPickerOverlay
          title="Race Setup"
          onClose={() => {
            setShowSetupPicker(false);
          }}
          triggerRef={subPickerTriggerRef}
        >
          <RaceSetupPicker
            initialCharacterId={characterId}
            initialBodyId={bodyId}
            initialWheelId={wheelId}
            initialGliderId={gliderId}
            onComplete={(setup) => {
              setPickedCharacterId(setup.characterId);
              setPickedBodyId(setup.bodyId);
              setPickedWheelId(setup.wheelId);
              setPickedGliderId(setup.gliderId);
              setShowSetupPicker(false);
            }}
          />
        </SubPickerOverlay>
      )}
    </div>
  );
}

// ── Sub-picker overlay (full-screen drink / race-setup picker) ──────

type SubPickerOverlayProps = {
  /** Dialog accessible name and visible heading, e.g. "Select Drink". */
  title: string;
  /** Close the picker — wired to the Back button and the Escape handler. */
  onClose: () => void;
  /** The sheet control that opened the picker; focus restores here on close. */
  triggerRef: RefObject<HTMLElement | null>;
  children: ReactNode;
};

// A full-screen sub-view of the run sheet. useModalA11y gives it the sheet's own
// modal a11y: focus seats into the picker on open, Escape and Back close it, the
// Tab trap keeps focus inside, and focus restores to `triggerRef` on close
// (react.md § 10). The sheet behind is made `inert` by the parent while this is
// mounted, so the two dialogs never both own focus. The dialog takes its
// accessible name from the visible heading (aria-labelledby), matching
// Home.tsx's CreateSessionModal.
function SubPickerOverlay({
  title,
  onClose,
  triggerRef,
  children,
}: SubPickerOverlayProps) {
  const ref = useModalA11y(onClose, true, triggerRef);
  const headingId = useId();
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      className="fixed inset-0 z-50 bg-white flex flex-col"
    >
      <div className="flex items-center justify-between px-4 border-b border-gray-200">
        <button
          onClick={onClose}
          className="text-sm text-brand-primary min-h-touch inline-flex items-center px-2 -mx-2"
        >
          Back
        </button>
        <h2 id={headingId} className="text-sm font-semibold text-gray-900">
          {title}
        </h2>
        <div className="w-10" />
      </div>
      <div className="flex-1 overflow-y-auto p-4">{children}</div>
    </div>
  );
}

// ── Time Input Group (self-contained with auto-advance) ─────────────

type TimeInputGroupProps = {
  /** Accessible-name prefix for the three inputs, e.g. "Total time", "Lap 1". */
  groupLabel: string;
  fields: TimeFields;
  setFields: React.Dispatch<React.SetStateAction<TimeFields>>;
  large?: boolean;
  mRef?: React.RefObject<HTMLInputElement | null>;
  mmmRef?: React.RefObject<HTMLInputElement | null>;
  onComplete?: () => void;
  onBackspace?: () => void;
};

function TimeInputGroup({
  groupLabel,
  fields,
  setFields,
  large,
  mRef,
  mmmRef: extMmmRef,
  onComplete,
  onBackspace,
}: TimeInputGroupProps) {
  const fallbackMRef = useRef<HTMLInputElement>(null);
  const ssRef = useRef<HTMLInputElement>(null);
  const fallbackMmmRef = useRef<HTMLInputElement>(null);
  const resolvedMRef = mRef ?? fallbackMRef;
  const resolvedMmmRef = extMmmRef ?? fallbackMmmRef;

  const inputClass = large
    ? 'h-12 text-center text-xl font-mono bg-gray-100 rounded-xl border border-gray-300 outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-200'
    : 'h-10 text-center text-[15px] font-mono bg-gray-50 rounded-lg border border-gray-200 outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-200';
  const sepClass = large
    ? 'text-xl font-mono text-gray-400 font-bold'
    : 'text-[15px] font-mono text-gray-300 font-bold';

  const handleChange = (field: 'm' | 'ss' | 'mmm', maxLen: number) => {
    return (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = e.target.value.replace(/\D/g, '');
      if (val.length > maxLen) return;
      setFields((prev) => ({ ...prev, [field]: val }));
      if (val.length === maxLen) {
        if (field === 'm') ssRef.current?.focus();
        else if (field === 'ss') resolvedMmmRef.current?.focus();
        else onComplete?.();
      }
    };
  };

  const advanceFrom = (field: 'm' | 'ss' | 'mmm') => {
    if (field === 'm') ssRef.current?.focus();
    else if (field === 'ss') resolvedMmmRef.current?.focus();
    else onComplete?.();
  };

  const handleKeyDown = (field: 'm' | 'ss' | 'mmm', maxLen: number) => {
    return (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Backspace' && e.currentTarget.value === '') {
        e.preventDefault();
        if (field === 'mmm') ssRef.current?.focus();
        else if (field === 'ss') resolvedMRef.current?.focus();
        else onBackspace?.();
      } else if (
        /^[0-9]$/.test(e.key) &&
        e.currentTarget.value.length >= maxLen
      ) {
        // Field is full and user typed a digit — advance focus
        advanceFrom(field);
      }
    };
  };

  return (
    <div className="flex items-center gap-1.5 justify-center">
      <input
        ref={resolvedMRef}
        aria-label={`${groupLabel} minutes`}
        className={clsx(inputClass, large ? 'w-14' : 'w-10')}
        value={fields.m}
        onChange={handleChange('m', 1)}
        onKeyDown={handleKeyDown('m', 1)}
        inputMode="numeric"
        pattern="[0-9]*"
        placeholder="M"
        maxLength={1}
      />
      <span className={sepClass}>:</span>
      <input
        ref={ssRef}
        aria-label={`${groupLabel} seconds`}
        className={clsx(inputClass, large ? 'w-16' : 'w-12')}
        value={fields.ss}
        onChange={handleChange('ss', 2)}
        onKeyDown={handleKeyDown('ss', 2)}
        inputMode="numeric"
        pattern="[0-9]*"
        placeholder="SS"
        maxLength={2}
      />
      <span className={sepClass}>.</span>
      <input
        ref={resolvedMmmRef}
        aria-label={`${groupLabel} milliseconds`}
        className={clsx(inputClass, large ? 'w-[72px]' : 'w-14')}
        value={fields.mmm}
        onChange={handleChange('mmm', 3)}
        onKeyDown={handleKeyDown('mmm', 3)}
        inputMode="numeric"
        pattern="[0-9]*"
        placeholder="mmm"
        maxLength={3}
      />
    </div>
  );
}

// ── Slide to Confirm DQ ─────────────────────────────────────────────

type SlideToConfirmProps = {
  confirmed: boolean;
  onConfirm: () => void;
  onReset: () => void;
};

function SlideToConfirm({
  confirmed,
  onConfirm,
  onReset,
}: SlideToConfirmProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [offsetX, setOffsetX] = useState(0);
  const [trackWidth, setTrackWidth] = useState(280);
  const thumbW = 44;
  // Reserve 4px horizontal padding on both sides (thumb renders at left: offsetX + 4).
  const maxOffset = Math.max(0, trackWidth - thumbW - 8);

  // Measure track width after mount and on resize
  useEffect(() => {
    const measure = () => {
      if (trackRef.current) setTrackWidth(trackRef.current.offsetWidth);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
    };
  }, []);

  const handleMove = (clientX: number) => {
    if (!dragging || confirmed || !trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const x = Math.min(
      Math.max(0, clientX - rect.left - thumbW / 2 - 4),
      maxOffset,
    );
    setOffsetX(x);
  };

  const handleEnd = () => {
    if (!dragging) return;
    setDragging(false);
    const threshold = Math.max(0, maxOffset - 4);
    if (offsetX >= threshold) {
      setOffsetX(maxOffset);
      onConfirm();
    } else {
      setOffsetX(0);
    }
  };

  if (confirmed) {
    return (
      <button
        onClick={onReset}
        className="w-full flex items-center justify-between px-3.5 min-h-[48px] bg-red-50 border border-red-200 rounded-xl text-left"
      >
        <div>
          <div className="text-[14px] font-semibold text-red-700">
            Disqualified
          </div>
          <div className="text-[11px] text-red-400 mt-0.5">
            Excluded from leaderboards &middot; Tap to undo
          </div>
        </div>
        <span className="text-red-400 text-[18px]">{'\u2715'}</span>
      </button>
    );
  }

  const progress = Math.min(offsetX / (maxOffset || 1), 1);

  return (
    <div
      ref={trackRef}
      role="button"
      tabIndex={0}
      aria-label="Slide or press Enter to disqualify this run"
      className="relative w-full h-12 rounded-xl bg-gray-100 border border-gray-200 overflow-hidden select-none touch-none"
      // Drag starts anywhere on the track (the thumb is presentational, so a
      // press on it bubbles here). Keyboard users get an Enter/Space shortcut
      // since the slide gesture isn't operable from the keyboard.
      onMouseDown={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onMouseMove={(e) => {
        handleMove(e.clientX);
      }}
      onMouseUp={handleEnd}
      onMouseLeave={handleEnd}
      onTouchStart={() => {
        setDragging(true);
      }}
      onTouchMove={(e) => {
        // touches[0] is Touch | undefined under noUncheckedIndexedAccess;
        // a touchmove always carries at least one touch, but narrow anyway.
        const touch = e.touches[0];
        if (touch) handleMove(touch.clientX);
      }}
      onTouchEnd={handleEnd}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onConfirm();
        }
      }}
    >
      <div
        className="absolute inset-0 flex items-center justify-center pointer-events-none"
        style={{ opacity: 1 - progress * 1.5 }}
      >
        <span className="text-[13px] font-medium text-gray-400 tracking-wide">
          Slide to DQ &rarr;
        </span>
      </div>
      <div
        aria-hidden="true"
        className="absolute top-1 h-10 rounded-lg bg-danger shadow-md flex items-center justify-center cursor-grab active:cursor-grabbing"
        style={{
          width: thumbW,
          left: offsetX + 4,
          transition: dragging ? 'none' : 'left 0.25s ease',
        }}
      >
        <span className="text-white text-[16px] font-bold">&raquo;</span>
      </div>
    </div>
  );
}
