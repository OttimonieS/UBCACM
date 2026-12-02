# Custom Stage Sound Overrides (Optional)
#
# By default, BCA x CitraLand Marathon 2026 generates all stage audio cues using
# a built-in low-memory Web Audio DSP synthesizer (zero external MP3 required).
#
# If you ever want to replace any cue with a custom .mp3, .wav, or .ogg file:
# 1. Copy your audio file into this folder (`dist/sounds/` on the deployed server).
# 2. Add the cue key to `custom-overrides.json`, for example:
#
#    {
#      "spin_drum_roll": "/sounds/my-drumroll.mp3",
#      "winner_fanfare": "/sounds/my-fanfare.mp3"
#    }
#
# Available cue keys:
# - countdown             : 3-2-1 countdown pulse
# - prize_whoosh          : Prize card fly-in swoosh
# - box_landing           : Gift box drops onto stage
# - card_intake_whoosh    : Floating BIB cards swirling into open box
# - box_seal_snap         : Box lid snaps shut before shake
# - box_charge_rumble     : Shaking box tension ("about to explode") loop
# - box_pop               : Box lid popping open
# - box_explosion         : Explosion burst (Preset I / Grand Prize reveal)
# - card_out_whoosh       : Winner cards flying/emerging out of box
# - spin_tick             : Odometer spinning digit click
# - spin_drum_roll        : Continuous drum roll during number spin
# - digit_lock            : Individual digit column locking ping
# - number_reveal         : Full BIB reveal impact chord
# - winner_fanfare        : Pemenang confirmed celebration fanfare
# - grand_winner_fanfare  : Grand Prize confirmed celebration fanfare
# - confetti_pop          : Confetti cannon burst pop
