
all:
	vi-node index.mjs 2>&1 | tee errorfile.err
	not tty -s || vi -q errorfile.err
