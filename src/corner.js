'use strict';
window.notch.onState((next) => { S = next; document.querySelector('#ring').innerHTML = rings(50); });
