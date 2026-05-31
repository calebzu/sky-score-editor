import { Config } from "@remotion/cli/config";

Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);
// H.264 codec for the broadest playback compatibility
Config.setCodec("h264");
