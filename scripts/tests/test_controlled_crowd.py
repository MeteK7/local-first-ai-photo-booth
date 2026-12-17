import numpy as np
import pytest

from scripts.render_controlled_crowd import human


@pytest.mark.parametrize('yaw',np.linspace(0,2*np.pi,8,endpoint=False))
def test_raytraced_people_have_separate_clothes_skin_and_transparent_surroundings(yaw):
    materials,light,scale=human(yaw)
    assert {0,1,2,3,4,5} <= set(np.unique(materials))
    assert not np.any(materials[0]) and not np.any(materials[-1])
    assert not np.any(materials[:,0]) and not np.any(materials[:,-1])
    assert np.all((light[materials>0]>=.45)&(light[materials>0]<=1))
    # Skin occupies a small part of a fully clothed upright human, rather
    # than supplying a large skin-coloured facial tile.
    assert np.count_nonzero(materials==3)<np.count_nonzero(materials==1)
    assert scale>0


def test_rotation_changes_visible_geometry_without_scaling_the_human():
    front,_,scale_a=human(0)
    side,_,scale_b=human(np.pi/2)
    assert scale_a==scale_b
    assert not np.array_equal(front,side)
