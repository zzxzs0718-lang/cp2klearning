"""Synthetic regressions; no CP2K/GROMACS simulation or research data required."""
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1] / "assets" / "scripts"


def frame(step, time, atoms):
    return f"{len(atoms)}\n i = {step}, time = {time:.6f}, E = -100.0\n" + "\n".join(atoms) + "\n"


class TrajectoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.cwd = Path(self.temp.name)
        self.pos = frame(0, 0, ["Ag 1 2 3", "O 4 5 6"]) + frame(5, 2.5, ["Ag 1 2 4", "O 4 5 7"])
        (self.cwd / "pos.xyz").write_text(self.pos)
        (self.cwd / "cp2k-1.cell").write_text("# Step Time [fs] cell vectors\n0 0 10 0 0 0 20 0 0 0 30 6000\n5 2.5 10 0 0 0 20 0 0 0 30 6000\n")

    def run_script(self, script, *args):
        return subprocess.run([sys.executable, str(SCRIPTS / script), *args],
                              cwd=self.cwd, capture_output=True, text=True)

    def convert(self, *args):
        return self.run_script("cp2k2gro.py", "-x", "pos.xyz", "-f", "agro.gro", *args)

    def test_convert_default_units_and_exact_suffix(self):
        r = self.convert("-a")
        self.assertEqual(r.returncode, 0, r.stderr)
        lines = (self.cwd / "agro.gro").read_text().splitlines()
        self.assertEqual(float(lines[0].split("=")[1]), 0.0)
        self.assertEqual(float(lines[5].split("=")[1]), 0.0025)
        self.assertEqual([float(lines[2][j:j+8]) for j in (20, 28, 36)], [0.1, 0.2, 0.3])
        self.assertEqual([float(a) for a in lines[4].split()[:3]], [1.0, 2.0, 3.0])
        self.assertTrue((self.cwd / "agro.top").exists())
        self.assertTrue((self.cwd / "agro.mdp").exists())

    def test_velocity_matching_and_units(self):
        (self.cwd / "vel.xyz").write_text(frame(0, 0, ["Ag 0.001 0 0", "O 0 0 0"]) +
                                         frame(5, 2.5, ["Ag 0.001 0 0", "O 0 0 0"]))
        r = self.convert("-v", "vel.xyz")
        self.assertEqual(r.returncode, 0, r.stderr)
        line = (self.cwd / "agro.gro").read_text().splitlines()[2]
        self.assertAlmostEqual(float(line[44:52]), 2.1877)

    def test_mismatched_velocity_steps_rejected(self):
        (self.cwd / "vel.xyz").write_text(frame(1, 0.5, ["Ag 0 0 0", "O 0 0 0"]) +
                                         frame(6, 3.0, ["Ag 0 0 0", "O 0 0 0"]))
        r = self.convert("-v", "vel.xyz")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("steps/times differ", r.stderr)
        self.assertFalse((self.cwd / "agro.gro").exists())

    def test_mismatched_velocity_labels_rejected(self):
        (self.cwd / "vel.xyz").write_text(frame(0, 0, ["O 0 0 0", "Ag 0 0 0"]) +
                                         frame(5, 2.5, ["O 0 0 0", "Ag 0 0 0"]))
        r = self.convert("-v", "vel.xyz")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("labels/order differ", r.stderr)
        self.assertFalse((self.cwd / "agro.gro").exists())

    def test_restarted_duplicate_frame_rejected(self):
        (self.cwd / "pos.xyz").write_text(self.pos + frame(5, 2.5, ["Ag 1 2 3", "O 4 5 6"]))
        r = self.convert()
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("duplicate", r.stderr)
        self.assertFalse((self.cwd / "agro.gro").exists())

    def test_truncated_xyz_no_partial_output(self):
        (self.cwd / "pos.xyz").write_text(self.pos + "2\n i = 10, time = 5.0, E = -100\nAg 0 0 0\n")
        r = self.convert()
        self.assertNotEqual(r.returncode, 0)
        self.assertFalse((self.cwd / "agro.gro").exists())

    def test_cell_missing_step_rejected(self):
        (self.cwd / "cp2k-1.cell").write_text("0 0 10 0 0 0 20 0 0 0 30 6000\n6 2.5 10 0 0 0 20 0 0 0 30 6000\n")
        r = self.convert()
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("Missing cell record", r.stderr)
        self.assertFalse((self.cwd / "agro.gro").exists())

    def test_rotated_cell_rejected(self):
        (self.cwd / "cp2k-1.cell").write_text("0 0 10 1 0 0 20 0 0 0 30 6000\n5 2.5 10 1 0 0 20 0 0 0 30 6000\n")
        r = self.convert()
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("Unsupported cell", r.stderr)
        self.assertFalse((self.cwd / "agro.gro").exists())

    def test_existing_output_preserved(self):
        output = self.cwd / "agro.gro"
        output.write_text("previous output")
        r = self.convert()
        self.assertNotEqual(r.returncode, 0)
        self.assertEqual(output.read_text(), "previous output")

    def test_z_coordinates_and_header_not_atoms(self):
        (self.cwd / "pos.xyz").write_text("2\nO 1 2 999\nAg 1 2 3\nO\t4\t5\t6\n" + frame(5, 2.5, ["Ag 1 2 4", "O 4 5 7"]))
        r = self.run_script("zdistr.py", "pos.xyz", "O")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual((self.cwd / "distance-O.xyz").read_text().splitlines(), ["6", "7"])

    def test_z_truncated_preserves_prior_output(self):
        path = self.cwd / "distance-O.xyz"
        path.write_text("previous result")
        (self.cwd / "pos.xyz").write_text(self.pos + "2\ncomment\nO 0 0 1\n")
        r = self.run_script("zdistr.py", "pos.xyz", "O")
        self.assertNotEqual(r.returncode, 0)
        self.assertEqual(path.read_text(), "previous result")

    def test_centroid_uses_actual_count_and_element(self):
        (self.cwd / "pos.xyz").write_text(frame(0, 0, ["Ag 0 0 0", "Ag 4 0 0", "O 99 99 99"]) +
                                         frame(5, 2.5, ["Ag 10 0 0", "Ag 14 0 0", "O 99 99 99"]))
        r = self.run_script("masscenter-TiO2.py", "pos.xyz", "Ag")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual((self.cwd / "distance.xyz").read_text().splitlines(), ["2"] * 4)


if __name__ == "__main__":
    unittest.main()
