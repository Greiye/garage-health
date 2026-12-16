// Shared framing for every ELM327 link (Bluetooth Classic, Web Serial, BLE,
// and the Node serial port the integration tests use).
//
// The ELM327 is a half-duplex, line-oriented device: the host sends one
// command terminated by CR, the adapter answers with zero or more lines and
// then prints a ">" prompt when it is ready for the next command. A reply is
// therefore "everything up to the last >". Subclasses only provide write().

export class PromptTransport {
  constructor() {
    this.buffer = '';
    this.waiter = null;
  }

  /** Feed raw text from the link. Resolves the pending command once ">" arrives. */
  onData(chunk) {
    this.buffer += chunk;
    if (this.buffer.includes('>') && this.waiter) {
      const out = this.buffer.slice(0, this.buffer.lastIndexOf('>'));
      this.buffer = '';
      const w = this.waiter;
      this.waiter = null;
      w.resolve(out);
    }
  }

  /** Fail the pending command (link dropped, port closed). */
  fail(err) {
    const w = this.waiter;
    this.waiter = null;
    w?.reject?.(err);
  }

  /**
   * Send one command and resolve with the raw reply (prompt stripped).
   * Rejects with "Timeout on <cmd>" if no prompt arrives in time. Input that
   * arrived before the command (a late reply to an earlier, timed-out
   * command) is dropped so it can't be read as this command's answer.
   */
  async send(cmd, timeout = 4000) {
    this.buffer = '';
    const done = new Promise((resolve, reject) => {
      this.waiter = { resolve, reject };
      setTimeout(() => {
        if (this.waiter?.resolve === resolve) {
          this.waiter = null;
          reject(new Error(`Timeout on ${cmd}`));
        }
      }, timeout);
    });
    await this.write(cmd + '\r');
    return done;
  }

  // eslint-disable-next-line no-unused-vars
  async write(text) {
    throw new Error('write() not implemented');
  }
}
