/** Публичный API ввода этапа 5Б. */
export {
  DOUBLE_TAP_BOOST_SECONDS,
  DOUBLE_TAP_DISTANCE,
  DOUBLE_TAP_WINDOW,
  FOLLOW_DEAD_ZONE,
  FOLLOW_TAP_INDICATOR_SECONDS,
  JOYSTICK_DEAD_ZONE,
  JOYSTICK_RADIUS,
  MAX_POINTERS,
  PointerRouter,
} from './pointer-router';
export type {
  ControlMode,
  FollowIndicatorVisualState,
  InputVisualSource,
  JoystickVisualState,
  PointerInput,
  PointerMoveInput,
  PointerRole,
  PointerTarget,
} from './pointer-router';
export { TouchInput } from './touch';
export type { TouchInputElements } from './touch';
