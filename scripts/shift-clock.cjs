// Dev aid: run the app or the tests as if on a later day.
//   DATE_SHIFT_MS=2678400000 NODE_OPTIONS="--require ./scripts/shift-clock.cjs" npx playwright test
const RealDate = Date;
const OFFSET = Number(process.env.DATE_SHIFT_MS || 0);
if (OFFSET) {
  function ShiftedDate(...args) {
    if (!new.target) return new RealDate(RealDate.now() + OFFSET).toString();
    const d = args.length === 0 ? new RealDate(RealDate.now() + OFFSET) : new RealDate(...args);
    Object.setPrototypeOf(d, new.target.prototype);
    return d;
  }
  ShiftedDate.prototype = RealDate.prototype;
  ShiftedDate.now = () => RealDate.now() + OFFSET;
  ShiftedDate.parse = RealDate.parse;
  ShiftedDate.UTC = RealDate.UTC;
  globalThis.Date = ShiftedDate;
}
