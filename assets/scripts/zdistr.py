# -*- coding:utf-8 -*-

"""
@author: Jin-Cheng Liu
@file: masscenter
@time: 2/19/2017 10:03 PM

Maintenance: stream complete standard XYZ frames and reject corrupt records.
This extracts Cartesian z (normally Å), not surface-relative distance or density.
"""

import argparse
import math
import os
import tempfile


def extract_z(filename, element, outfile):
    frames = matches = 0
    expected_count = None
    # Preserve any prior result if the trajectory is incomplete.
    if os.path.exists(outfile) and os.path.samefile(filename, outfile):
        raise ValueError("Output must not replace the input trajectory")
    fd, temporary = tempfile.mkstemp(prefix=".zdistr-", dir=os.path.dirname(os.path.abspath(outfile)))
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
                for _ in range(count):
                    fields = src.readline().split()
                    if len(fields) != 4:
                        raise ValueError(f"Frame {frames}: expected a complete XMOL atom record")
                    xyz = list(map(float, fields[1:]))
                    if not all(map(math.isfinite, xyz)):
                        raise ValueError(f"Frame {frames}: non-finite coordinate")
                    if fields[0] == element:
                        out.write(f"{xyz[2]:.16g}\n")
                        matches += 1
            if not frames or not matches:
                raise ValueError("Empty trajectory or no matching atoms")
        os.replace(temporary, outfile)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    return frames, matches


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trajectory", help="CP2K XMOL/XYZ (Cartesian coordinates in Å)")
    parser.add_argument("element", help="exact atom label, e.g. O")
    args = parser.parse_args()
    if not args.element.isalnum():
        parser.error("element must be an alphanumeric atom label")
    outfile = f"distance-{args.element}.xyz"
    try:
        frames, matches = extract_z(args.trajectory, args.element, outfile)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"{exc}\n")
    print(f"{frames} frames, {matches} z coordinates written to {outfile}")


if __name__ == "__main__":
    main()
