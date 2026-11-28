Initial

## Updating a target

Run `./14_update_target.sh user@target-host` from the development host to build
the frontend and Python package, then install the package on the target over
SSH. The target SSH user must be the same account that runs `kestro-iot.service`.

Alternatively, run `./14_update_target.sh` on the target from the repository
mounted at `$HOME/host`. Both modes install the update without restarting the
service. Press the restart button in the Kestro IoT dashboard to load the new
version.