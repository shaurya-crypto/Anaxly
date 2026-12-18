/**
 * pcm-recorder-processor.js
 * AudioWorkletProcessor that streams microphone audio buffers to the main thread.
 * Replaces deprecated ScriptProcessorNode.
 */
class PCMRecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    // Aggregate audio chunks to ~40ms (e.g. 960 samples at 24kHz, 1920 at 48kHz, 640 at 16kHz)
    // Ensures fast conversational barge-in without WebSocket frame flooding
    const rate = typeof sampleRate !== 'undefined' ? sampleRate : 24000;
    this.bufferSize = Math.max(640, Math.round(rate * 0.04));
    this.buffer = new Float32Array(this.bufferSize);
    this.bufferIndex = 0;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    if (!input || !input[0]) {
      return true;
    }

    const channelData = input[0];
    const len = channelData.length;

    for (let i = 0; i < len; i++) {
      this.buffer[this.bufferIndex++] = channelData[i];
      if (this.bufferIndex >= this.bufferSize) {
        // Post the collected float chunk to main thread
        const chunk = new Float32Array(this.buffer);
        this.port.postMessage(chunk, [chunk.buffer]);
        this.bufferIndex = 0;
      }
    }

    return true;
  }
}

registerProcessor("pcm-recorder-processor", PCMRecorderProcessor);
