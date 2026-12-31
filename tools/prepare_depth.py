"""Precompute relative depth for the built-in scenes. Usage in README."""
import argparse
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort

def infer(net, rgb, long_edge):
    h, w = rgb.shape[:2]
    ratio = long_edge / max(h, w)
    size = tuple(max(14, round(k * ratio / 14) * 14) for k in (w, h))
    small = cv2.resize(rgb, size, interpolation=cv2.INTER_CUBIC).astype(np.float32)
    x = (small / 255.0 - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    x = x.transpose(2, 0, 1)[None].astype(np.float32)
    z = net.run(None, {'pixel_values': x})[0][0]
    lo, hi = np.percentile(z, (0.3, 99.7))
    return cv2.resize(np.clip((z-lo)/max(hi-lo, 0.000001), 0, 1), (w,h), interpolation=cv2.INTER_LINEAR)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('model', type=Path)
    parser.add_argument('scenes', type=Path)
    parser.add_argument('--edge', type=int, default=1036)
    args = parser.parse_args()
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 4
    net = ort.InferenceSession(str(args.model), sess_options=opts, providers=['CPUExecutionProvider'])
    for src in sorted(args.scenes.glob('*.webp'), key=lambda p:p.name != 'orbit.webp'):
        if src.stem.endswith('-thumb'):
            continue
        rgb = cv2.cvtColor(cv2.imread(str(src)), cv2.COLOR_BGR2RGB)
        d1 = infer(net, rgb, args.edge)
        d2 = infer(net, np.ascontiguousarray(rgb[:,::-1]), args.edge)[:,::-1]
        d3 = infer(net, rgb, round(args.edge * 0.72))
        depth = (d1+d2)*0.4+d3*0.2
        dest = src.with_name(src.stem+'-depth.png')
        assert cv2.imwrite(str(dest), np.rint(depth*255).astype(np.uint8), [cv2.IMWRITE_PNG_COMPRESSION,9])
        print(src.name, depth.shape, np.round(np.percentile(depth,[5,25,50,75,95]),2), dest.stat().st_size, flush=True)

if __name__ == '__main__':
    main()
