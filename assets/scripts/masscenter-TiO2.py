# -*- coding:utf-8 -*-

"""
@author: Jin-Cheng Liu
@file: masscenter
@time: 2/19/2017 10:03 PM

Maintenance: use the actual number of matching atoms in each frame.
For one element, its centroid equals its center of mass. Output distances
to this centroid, NOT center coordinates or distances to the TiO2 support.
Coordinates must already be consistently unwrapped for a periodic cluster.
"""

import argparse
import math
import os
import tempfile


def distances_to_centroid(filename, element, outfile):
    frames = 0
    expected_count = None
    if os.path.exists(outfile) and os.path.samefile(filename, outfile):
        raise ValueError("Output must not replace the input trajectory")
    fd, temporary = tempfile.mkstemp(prefix=".centroid-", dir=os.path.dirname(os.path.abspath(outfile)))
    try:
        with os.fdopen(fd, "w") as out, open(filename, "r") as src:
            while True:
                line = src.readline()
                if not line:
                    break
                frames += 1
                count = int(line)
                if count <= 0 or (expected_count is not None and count != expected_count):
                    raise ValueError(f"Frame {frames}: invalid or changed atom count")
                expected_count = count
                if not src.readline():
                    raise ValueError(f"Frame {frames}: missing XYZ comment")
                points = []
                for _ in range(count):
                    fields = src.readline().split()
                    if len(fields) != 4:
                        raise ValueError(f"Frame {frames}: expected a complete XMOL atom record")
                    xyz = list(map(float, fields[1:]))
                    if not all(map(math.isfinite, xyz)):
                        raise ValueError(f"Frame {frames}: non-finite coordinate")
                    if fields[0] == element:
                        points.append(xyz)
                if not points:
                    raise ValueError(f"Frame {frames}: no {element} atoms")
                centroid = [sum(x) / len(points) for x in zip(*points)]
                for point in points:
                    out.write(f"{math.dist(point, centroid):.16g}\n")
            if not frames:
                raise ValueError("Empty trajectory")
        os.replace(temporary, outfile)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    return frames


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trajectory", help="unwrapped Cartesian CP2K XMOL/XYZ")
    parser.add_argument("element", nargs="?", default="Au")
    args = parser.parse_args()
    try:
        frames = distances_to_centroid(args.trajectory, args.element, "distance.xyz")
    except (OSError, ValueError) as exc:
        parser.exit(1, f"{exc}\n")
    print(f"{frames} frames; distances to the {args.element} centroid written to distance.xyz")


if __name__ == "__main__":
    main()
