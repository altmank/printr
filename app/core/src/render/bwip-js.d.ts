// bwip-js ships types only under its browser/node export conditions, which TS's `bundler` resolution doesn't pick.
// We use just `raw` (the module pattern); see codes.ts.
declare module 'bwip-js' {
  const bwipjs: {
    raw(bcid: string, text: string, opts?: Record<string, unknown>): ({ sbs: number[] } | { pixs: number[]; pixx: number; pixy: number })[];
  };
  export default bwipjs;
}
