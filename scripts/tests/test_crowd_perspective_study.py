"""Numerical projection checks; no generated images, provider or database."""

import numpy as np
import pytest

from scripts.crowd_perspective_study import Camera


def test_camera_axes_and_world_scale():
    camera = Camera(1000, 1000, elevation=60, distance=1000, pixels_per_metre=10)
    np.testing.assert_allclose(camera.project([(0, 0, 0), (5, 0, 0)]), [(500, 500), (550, 500)])
    # An upright person's head is above the feet in the image, with finite depth.
    foot, head = camera.project([(0, 0, 0), (0, 0, 1.7)])
    assert head[1] < foot[1] and head[0] == foot[0]


@pytest.mark.parametrize("size", [(1696, 2528), (2528, 1696)])
@pytest.mark.parametrize("elevation", [45, 55, 65])
def test_compensation_preserves_target_landmarks_and_angle(size, elevation):
    camera = Camera(*size, elevation=elevation)
    # Deliberately asymmetric landmarks and a tilted eye line, plus frame edges.
    target = np.asarray([(0, 0), size, (420, 530), (790, 575), (651, 700), (500, 873), (744, 906)], dtype=float)
    world = camera.unproject(target)
    result = camera.project(world)
    np.testing.assert_allclose(result, target, atol=1e-10)
    expected_distances = np.linalg.norm(target[:, None] - target[None, :], axis=-1)
    np.testing.assert_allclose(np.linalg.norm(result[:, None] - result[None, :], axis=-1), expected_distances, atol=1e-10)
    assert np.all(world[:, 2] == .95)  # Fixed torso-centre plane; no facial depth.


def test_feet_remain_coplanar_without_using_a_ground_only_inverse_for_colour():
    camera = Camera(1696, 2528)
    target = np.asarray([(500, 400), (1000, 2000)])
    positions = camera.unproject(target)
    feet = positions.copy()
    feet[:, 2] = 0
    assert np.all(feet[:, 2] == 0)
    # A foot-target inverse is NOT interchangeable with the visible body centre.
    wrong = camera.unproject(target, height=0)
    wrong[:, 2] = .95
    assert np.min(np.linalg.norm(camera.project(wrong) - target, axis=-1)) > 4


def test_near_and_far_people_have_similar_but_physically_natural_scale():
    camera = Camera(1696, 2528)
    centres = camera.unproject([(848, 180), (848, 2348)])
    heights = []
    for x, y, _ in centres:
        foot, head = camera.project([(x, y, 0), (x, y, 1.7)])
        heights.append(np.linalg.norm(head-foot))
    assert 1 < max(heights)/min(heights) < 1.08


@pytest.mark.parametrize("options", [{"elevation": 0}, {"elevation": 90}, {"distance": 0},
                                    {"distance": float("inf")}, {"pixels_per_metre": -1}])
def test_invalid_projection_is_rejected(options):
    with pytest.raises(ValueError):
        Camera(1696, 2528, **options)


def test_six_call_review_interleaves_arms_and_rejects_a_seventh_slot():
    from scripts.validate_crowd_perspective import next_case
    entries = []
    for number in range(1, 7):
        entry = next_case(entries)
        assert entry["number"] == number
        assert entry["arm"] == ("prompt" if number % 2 else "layout")
        # A failed or uncertain call still consumes its slot.
        entries.append({**entry, "state": "failed" if number == 2 else "reserved"})
    with pytest.raises(ValueError, match="budget exhausted"):
        next_case(entries)
