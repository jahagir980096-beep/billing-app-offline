// Browser-safe stream / readable-stream shim required by cipher-base & hash-base inside mdb-reader.
// Uses ES5 function constructors (NOT ES6 classes) because cipher-base and hash-base invoke
// `Transform.call(this)` with `inherits(SubClass, Transform)`, which throws on ES6 class constructors.
// Also avoids pulling legacy Node `readable-stream` (which references `process` and `global`) into
// the Vite / Electron renderer / Cloudflare browser bundle.

export interface StreamLike {
  pipe<T>(dest: T): T;
  on?(event: string, listener: (...args: unknown[]) => void): this;
  once?(event: string, listener: (...args: unknown[]) => void): this;
  emit?(event: string, ...args: unknown[]): boolean;
  removeListener?(event: string, listener: (...args: unknown[]) => void): this;
}

export interface StreamConstructor<T = StreamLike> {
  new (...args: unknown[]): T;
  (this: unknown, ...args: unknown[]): void;
  prototype: T;
}

function StreamFn(this: unknown) {
  // no-op base constructor safe for both `new Stream()` and `Stream.call(this)`
}
StreamFn.prototype.pipe = function pipe<T>(dest: T): T {
  return dest;
};
StreamFn.prototype.on = function on(this: unknown) {
  return this;
};
StreamFn.prototype.once = function once(this: unknown) {
  return this;
};
StreamFn.prototype.emit = function emit(): boolean {
  return false;
};
StreamFn.prototype.removeListener = function removeListener(this: unknown) {
  return this;
};

function ReadableFn(this: unknown) {
  StreamFn.call(this);
}
ReadableFn.prototype = Object.create(StreamFn.prototype);
ReadableFn.prototype.constructor = ReadableFn;
ReadableFn.prototype.push = function push(_chunk: unknown): boolean {
  return true;
};

function WritableFn(this: unknown) {
  StreamFn.call(this);
}
WritableFn.prototype = Object.create(StreamFn.prototype);
WritableFn.prototype.constructor = WritableFn;
WritableFn.prototype.write = function write(_chunk: unknown): boolean {
  return true;
};
WritableFn.prototype.end = function end(this: unknown) {
  return this;
};

function DuplexFn(this: unknown) {
  ReadableFn.call(this);
}
DuplexFn.prototype = Object.create(ReadableFn.prototype);
DuplexFn.prototype.constructor = DuplexFn;
DuplexFn.prototype.write = function write(_chunk: unknown): boolean {
  return true;
};
DuplexFn.prototype.end = function end(this: unknown) {
  return this;
};

function TransformFn(this: unknown) {
  DuplexFn.call(this);
}
TransformFn.prototype = Object.create(DuplexFn.prototype);
TransformFn.prototype.constructor = TransformFn;

function PassThroughFn(this: unknown) {
  TransformFn.call(this);
}
PassThroughFn.prototype = Object.create(TransformFn.prototype);
PassThroughFn.prototype.constructor = PassThroughFn;

export const Stream = StreamFn as unknown as StreamConstructor;
export const Readable = ReadableFn as unknown as StreamConstructor;
export const Writable = WritableFn as unknown as StreamConstructor;
export const Duplex = DuplexFn as unknown as StreamConstructor;
export const Transform = TransformFn as unknown as StreamConstructor;
export const PassThrough = PassThroughFn as unknown as StreamConstructor;

export default {
  Stream,
  Readable,
  Writable,
  Duplex,
  Transform,
  PassThrough,
};
