// Declarations for the members used by src/live/go2rtc.ts. Source: video-rtc.js in this folder.
export declare class VideoRTC extends HTMLElement {
  mode: string;
  media: string;
  pcConfig: RTCConfiguration;
  video: HTMLVideoElement | null;
  ws: WebSocket | null;
  pc: RTCPeerConnection | null;
  wsState: number;
  pcState: number;
  wsURL: string;
  set src(value: string);
  play(): void;
  connectedCallback(): void;
  disconnectedCallback(): void;
  onconnect(): boolean | undefined;
  onclose(): void;
  ondisconnect(): void;
}
