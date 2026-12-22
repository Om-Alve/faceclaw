// app/ui/interface-style.ts for the module loaders of tests about the Classic
// interface, which must not depend on what the default is. `classic` also
// stands in for Stereo's own modules, which Classic loads and never uses.
// Stereo's tests (tests/stereo.test.cjs) hand their loaders `stereo` instead.
const style = (stereo) => ({
  stereoInterface: () => stereo, INTERFACE_STYLE_KEY: 'display.interface',
  INTERFACE_STYLE_VALUES: ['stereo', 'classic'], DEFAULT_INTERFACE_STYLE: 'stereo',
});
const STEREO_MODULE = /(^|\/)(interface-style|stereo\/[\w-]+|launcher-wheel)$/;
exports.isStereoModule = (name) => STEREO_MODULE.test(name);
exports.classic = { ...style(false), StereoWheel: class {}, LauncherWheel: class { reset() {} } };
exports.stereo = style(true);
