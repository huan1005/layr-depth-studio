"""Estimate the optional reference scene's foreground probability mask."""
import argparse
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort

def predict(image, weights):
    sess = ort.InferenceSession(str(weights), providers=['CPUExecutionProvider'])
    x = cv2.resize(image, (1024,1024), interpolation=cv2.INTER_LINEAR)[:,:,::-1]
    x = ((x / 255 - [.485,.456,.406]) / [.229,.224,.225])
    inp = x.transpose(2,0,1)[None].astype('float32')
    return sess.run(None, {'input_image':inp})[0][0,0]

def estimate_mask(image, logits):
    h, w = image.shape[:2]
    prob = 1 / (1 + np.exp(-np.clip(logits, -32, 32)))
    prob = cv2.resize(prob, (w,h), interpolation=cv2.INTER_LINEAR)
    # Guided refinement of the model prediction using the full-size input.
    blur = lambda t: cv2.boxFilter(t, -1, (7,7))
    guide = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY).astype('float32') / 255
    mu, mp = blur(guide), blur(prob)
    a = (blur(guide*prob) - mu*mp) / (blur(guide**2)-mu**2+.002)
    b = mp - a*mu
    fine = blur(a)*guide + blur(b)
    return np.uint8(np.clip((fine*.72+prob*.28-.18)/.72,0,1)*255+.5)

if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('model', type=Path)
    args.add_argument('scene_dir', type=Path)
    opt = args.parse_args()
    img = cv2.imread(str(opt.scene_dir/'orbit.webp'))
    mask = estimate_mask(img, predict(img, opt.model))
    assert cv2.imwrite(str(opt.scene_dir/'orbit-matte.png'), mask,
                       [cv2.IMWRITE_PNG_COMPRESSION, 9])
