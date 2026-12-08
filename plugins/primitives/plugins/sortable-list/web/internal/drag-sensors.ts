import type { PointerEvent, TouchEvent } from "react";
import {
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type KeyboardSensorOptions,
  type PointerSensorOptions,
  type SensorDescriptor,
  type SensorOptions,
  type SensorProps,
  type TouchSensorOptions,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { isChromeGesture } from "@plugins/primitives/plugins/dom/plugins/gesture-origin/web";
import {
  claimPress,
  isHoldOwned,
  pickUpByTouch,
} from "@plugins/primitives/plugins/dom/plugins/gestures/web";
import { DRAG_ACTIVATION } from "@plugins/primitives/plugins/dom/plugins/gestures/core";
import {
  isFingerPointer,
  isPhysicalTouch,
  useIsTouch,
} from "@plugins/primitives/plugins/dom/plugins/input-mode/web";

/** A mouse or a pen drags after 4px, so a click still clicks. */
const POINTER_OPTIONS: PointerSensorOptions = {
  activationConstraint: DRAG_ACTIVATION.pointer,
};

/**
 * A finger drags after a 250ms hold, so a finger that moves at once scrolls
 * the list. dnd-kit calls `onActivation` from the activator — on the press's
 * `touchstart`, before the hold — so the long-press timer stands down on
 * something draggable: its menu opens at the pick-up instead (gestures'
 * `pickUpByTouch`), and closes if the hold moves on into a drag.
 */
const TOUCH_OPTIONS: TouchSensorOptions = {
  activationConstraint: DRAG_ACTIVATION.touch,
  onActivation: ({ event }) => claimPress(event),
};

const KEYBOARD_OPTIONS: KeyboardSensorOptions = {
  coordinateGetter: sortableKeyboardCoordinates,
};

/**
 * The one drag-sensor set every dnd-kit context mounts (sortable-list,
 * rank-reorder, the page editor): no caller writes an activation constraint,
 * so every drag in the app answers a mouse, a pen and a finger the same way.
 *
 * - **Mouse and pen** — pointer events, after `DRAG_ACTIVATION.pointer`.
 * - **A mouse acting as a finger** — while Touch mode forces touch in this
 *   window (input-mode's `isFingerPointer`, read at the press), the same
 *   pointer sensor takes a mouse press as a finger's: after the finger's hold,
 *   claiming the press from the long-press menu, and standing down on an item
 *   that owns its hold, as the touch sensor does — so a laptop tries the touch
 *   drag with its mouse. One sensor, the constraint picked per press: dnd-kit
 *   keys a draggable's listeners by event name, so a second `onPointerDown`
 *   sensor would replace this one (and its mouse and pen drags) outright.
 * - **Finger** — touch events, after `DRAG_ACTIVATION.touch`'s hold. dnd-kit's
 *   TouchSensor cancels the touch's moves once it activates, so the page does
 *   not scroll under the drag, while a finger that moves before the hold
 *   ends is left to scroll. (The pointer sensor ignores touch pointers, so
 *   the two never both start.) Mounted only where the user points by touch
 *   (`useIsTouch`): the sensor keeps a non-passive `touchmove` listener on the
 *   window while it is mounted — iOS needs one in place before the touch for
 *   the drag's `preventDefault` to hold — which makes the browser wait for
 *   the page before it starts any touch scroll. A mouse device never pays
 *   for that; a touch laptop whose mouse hovers drags by mouse only.
 * - **Keyboard** — with `keyboard`, Space/Enter on the handle picks the item
 *   up and the arrows move it among sortable neighbours.
 *
 * A finger's hold that picks an item up says so (gestures' `pickUpByTouch`):
 * a haptic tick where the device has one, and the item pops. A mouse's drag
 * has neither.
 *
 * A finger's press on an item that owns its hold (gestures' `holdOwnerProps`
 * — a selectable row at rest, whose long-press selects) is not a drag: the
 * touch activator stands down, so the 250ms drag never beats the 450ms
 * long-press. The item drops the mark when its hold is free again (selection
 * mode, where a tap selects), and the same hold then drags.
 *
 * Every activator fires only on a press that is the handle's own
 * (`isChromeGesture`): not one bubbled through React from a portaled popover
 * opened inside the handle, and not one in text entry. Without it, a
 * press-and-drag selecting text in a pane header's popover or its path
 * editor picked the whole column up instead.
 */
export function useDragSensors({
  keyboard = false,
}: { keyboard?: boolean } = {}): SensorDescriptor<SensorOptions>[] {
  const pointer = useSensor(chromePointerSensor(), POINTER_OPTIONS);
  const touch = useSensor(chromeTouchSensor(), TOUCH_OPTIONS);
  const keys = useSensor(KeyboardSensor, KEYBOARD_OPTIONS);
  return useSensors(
    pointer,
    useIsTouch() ? touch : null,
    keyboard ? keys : null,
  );
}

let pointerClass: typeof PointerSensor | undefined;
let touchClass: typeof TouchSensor | undefined;

// Defined on first use, not at module load: build-time barrel imports load
// this module against stubbed dnd-kit, whose sensors are no classes.
function chromePointerSensor(): typeof PointerSensor {
  pointerClass ??= class ChromePointerSensor extends PointerSensor {
    static override activators = [
      {
        eventName: "onPointerDown" as const,
        handler: (event: PointerEvent, opts: PointerSensorOptions): boolean => {
          // A real touch is the touch sensor's (its touch events); a mouse
          // acting as a finger stays here.
          if (isPhysicalTouch(event.pointerType) || !isChromeGesture(event))
            return false;
          const finger = isFingerPointer(event.pointerType);
          // A finger-mouse's hold on an item that owns it is the item's.
          if (finger && isHoldOwned(event.target, event.currentTarget))
            return false;
          if (!PointerSensor.activators.every((a) => a.handler(event, opts)))
            return false;
          if (finger) claimPress(event.nativeEvent);
          return true;
        },
      },
    ];

    constructor(props: ConstructorParameters<typeof PointerSensor>[0]) {
      const finger =
        props.event instanceof globalThis.PointerEvent &&
        isFingerPointer(props.event.pointerType);
      super(
        finger
          ? pickingUp({
              ...props,
              options: {
                ...props.options,
                activationConstraint: DRAG_ACTIVATION.touch,
              },
            })
          : props,
      );
    }
  };
  return pointerClass;
}

/**
 * A finger's sensor props that say when the hold picked the item up: gestures'
 * `pickUpByTouch` on start (the tick, the ring of the press it claimed
 * pulses, the item pops). Wrap the props of every sensor a finger drags with.
 */
function pickingUp<P extends SensorProps<unknown>>(props: P): P {
  return {
    ...props,
    onStart: (coordinates) => {
      pickUpByTouch(props.event, props.activeNode.node.current);
      props.onStart(coordinates);
    },
  };
}

function chromeTouchSensor(): typeof TouchSensor {
  touchClass ??= class ChromeTouchSensor extends TouchSensor {
    constructor(props: SensorProps<TouchSensorOptions>) {
      super(pickingUp(props));
    }

    static override activators = [
      {
        eventName: "onTouchStart" as const,
        handler: (event: TouchEvent, opts: TouchSensorOptions): boolean =>
          isChromeGesture(event) &&
          !isHoldOwned(event.target, event.currentTarget) &&
          TouchSensor.activators.every((a) => a.handler(event, opts)),
      },
    ];
  };
  return touchClass;
}
