import React, { useRef, useState, useEffect } from 'react';
import { Canvas, useFrame, useLoader } from '@react-three/fiber';
import { OrbitControls, Environment } from '@react-three/drei';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader';
import * as THREE from 'three';

// Character with bone visualization
function AnalyzedCharacter({ fbxUrl, highlightedBones, showSkeleton, customAnimation }) {
  const group = useRef();
  const [mixer, setMixer] = useState(null);
  const [fbx, setFbx] = useState(null);
  const [skeleton, setSkeleton] = useState(null);
  const mixerRef = useRef(null);
  const fbxRef = useRef(null);
  const skeletonRef = useRef(null);
  const actionsRef = useRef([]);

  useEffect(() => {
    if (!fbxUrl) return;
    
    // Cleanup previous resources using refs (current values)
    const cleanup = () => {
      if (mixerRef.current) {
        // Stop all actions
        actionsRef.current.forEach(action => {
          if (action) {
            action.stop();
            action.reset();
          }
        });
        actionsRef.current = [];
        mixerRef.current.stopAllAction();
        mixerRef.current.uncacheRoot(mixerRef.current.getRoot());
        mixerRef.current = null;
      }
      
      // Dispose previous FBX
      if (fbxRef.current) {
        fbxRef.current.traverse((child) => {
          if (child.geometry) child.geometry.dispose();
          if (child.material) {
            if (Array.isArray(child.material)) {
              child.material.forEach(mat => mat.dispose());
            } else {
              child.material.dispose();
            }
          }
        });
        fbxRef.current = null;
      }
      
      // Dispose previous skeleton
      if (skeletonRef.current) {
        skeletonRef.current.dispose();
        skeletonRef.current = null;
      }
    };
    
    // Cleanup before loading new file
    cleanup();
    
    // Reset state
    setMixer(null);
    setFbx(null);
    setSkeleton(null);
    
    const loader = new FBXLoader();
    loader.load(
      fbxUrl, 
      (loadedFbx) => {
        console.log('FBX loaded successfully:', loadedFbx);
        console.log('FBX animations:', loadedFbx.animations?.length || 0);
        console.log('FBX children count:', loadedFbx.children.length);
        
        loadedFbx.scale.setScalar(0.01);
        fbxRef.current = loadedFbx;
        setFbx(loadedFbx);

        // Create skeleton helper - handle different FBX structures
        // Handle both files with skinned meshes and motion-only files (bones only)
        let skeletonCreated = false;
        let animatedRoot = loadedFbx; // Default to the loaded FBX root
        let rootBone = null;
        
        // First, try to find skeleton from skinned meshes (standard FBX with character mesh)
        loadedFbx.traverse((child) => {
          if (child.isSkinnedMesh && child.skeleton && !skeletonCreated) {
            console.log('Found skinned mesh:', child.name);
            console.log('Skeleton bones count:', child.skeleton.bones?.length || 0);
            
            // Find the root bone - traverse up the parent chain to find true root
            if (child.skeleton.bones && child.skeleton.bones.length > 0) {
              // Method 1: Find bone with no parent or parent outside skeleton
              rootBone = child.skeleton.bones.find(bone => {
                if (!bone.parent) return true;
                // Check if parent is a bone but not in the skeleton bones array
                return bone.parent.isBone && !child.skeleton.bones.includes(bone.parent);
              });
              
              // Method 2: If all bones have parents in the array, traverse up to find root
              if (!rootBone) {
                let testBone = child.skeleton.bones[0];
                // Traverse up the parent chain to find the root
                while (testBone && testBone.parent && testBone.parent.isBone) {
                  if (!child.skeleton.bones.includes(testBone.parent)) {
                    rootBone = testBone.parent;
                    break;
                  }
                  testBone = testBone.parent;
                }
                // If we didn't find a root outside, use the first bone
                if (!rootBone) {
                  rootBone = child.skeleton.bones[0];
                }
              }
              
              console.log('Root bone found:', rootBone?.name);
            }
            
            if (rootBone) {
              try {
                const skeletonHelper = new THREE.SkeletonHelper(rootBone);
                skeletonHelper.material.linewidth = 3;
                skeletonRef.current = skeletonHelper;
                setSkeleton(skeletonHelper);
                skeletonCreated = true;
                animatedRoot = child; // Use the skinned mesh as animation root
                console.log('Skeleton helper created successfully from skinned mesh');
              } catch (error) {
                console.error('Failed to create skeleton helper:', error);
              }
            } else {
              console.warn('No root bone found for skeleton helper');
            }
          }
        });
        
        // Alternative: Look for bones directly in the scene (motion-only FBX files)
        // This handles files that have bones but no skinned mesh (like Mixamo motion-only exports)
        if (!skeletonCreated) {
          console.log('No skinned mesh found, looking for bones in scene (motion-only file?)');
          const allBones = [];
          
          // Collect all bones first
          loadedFbx.traverse((child) => {
            if (child.isBone) {
              allBones.push(child);
            }
          });
          
          console.log('Found', allBones.length, 'bones in scene');
          
          if (allBones.length > 0) {
            // Find the root bone by finding one with no parent or parent not in bones list
            rootBone = allBones.find(bone => {
              if (!bone.parent) return true;
              return !bone.parent.isBone || !allBones.includes(bone.parent);
            });
            
            // If all bones have parents, traverse up from first bone
            if (!rootBone) {
              let testBone = allBones[0];
              while (testBone && testBone.parent && testBone.parent.isBone) {
                if (!allBones.includes(testBone.parent)) {
                  rootBone = testBone.parent;
                  break;
                }
                testBone = testBone.parent;
              }
              // Fallback to first bone
              if (!rootBone) {
                rootBone = allBones[0];
              }
            }
            
            if (rootBone) {
              try {
                const skeletonHelper = new THREE.SkeletonHelper(rootBone);
                skeletonHelper.material.linewidth = 3;
                skeletonRef.current = skeletonHelper;
                setSkeleton(skeletonHelper);
                skeletonCreated = true;
                // For motion-only files, use the root bone or FBX root for animation
                animatedRoot = rootBone.parent || loadedFbx;
                console.log('Skeleton helper created from scene bones (motion-only file)');
                console.log('Root bone:', rootBone.name);
              } catch (error) {
                console.error('Failed to create skeleton helper from scene:', error);
              }
            }
          }
        }

        // Setup animation - use the appropriate root object
        // For motion-only files, animations are typically on the FBX root or root bone
        // Use custom animation if provided (for fused animations)
        const animationClip = customAnimation || (loadedFbx.animations && loadedFbx.animations.length > 0 ? loadedFbx.animations[0] : null);
        
        if (animationClip) {
          console.log('Setting up animation:', animationClip.name);
          console.log('Animation duration:', animationClip.duration);
          console.log('Animation tracks:', animationClip.tracks.length);
          if (customAnimation) {
            console.log('Using custom fused animation');
          }
          
          // Try multiple root objects in order of preference
          let animMixer = null;
          let action = null;
          
          // Strategy: Try different root objects until one works
          const rootCandidates = [
            animatedRoot,           // Skinned mesh or root bone parent
            rootBone,               // Root bone (for motion-only files)
            loadedFbx,              // FBX root (most common for motion-only)
            loadedFbx.children[0]   // First child (sometimes animation target)
          ].filter(Boolean); // Remove null/undefined
          
          console.log('Trying animation root candidates:', rootCandidates.map(r => r.name || r.type || 'unnamed'));
          
          for (const root of rootCandidates) {
            try {
              animMixer = new THREE.AnimationMixer(root);
              action = animMixer.clipAction(animationClip);
              
              // Check if action is valid (has tracks that match)
              if (action && action.getClip()) {
                console.log('Successfully created animation mixer with root:', root.name || root.type || 'unnamed');
                break;
              } else {
                animMixer = null;
                action = null;
              }
            } catch (error) {
              console.warn('Failed to create mixer with root:', root.name || root.type, error);
              animMixer = null;
              action = null;
            }
          }
          
          // If still no success, try with FBX root as last resort
          if (!action && !animMixer) {
            try {
              animMixer = new THREE.AnimationMixer(loadedFbx);
              action = animMixer.clipAction(animationClip);
              console.log('Using FBX root as animation target (fallback)');
            } catch (error) {
              console.error('Failed to create mixer with FBX root:', error);
            }
          }
          
          if (action && animMixer) {
            action.reset();
            action.setLoop(THREE.LoopRepeat);
            action.setEffectiveTimeScale(1.0); // Ensure normal playback speed
            action.clampWhenFinished = false; // Don't clamp at end
            action.play();
            actionsRef.current = [action];
            mixerRef.current = animMixer;
            setMixer(animMixer);
            console.log('Animation started successfully');
            console.log(`  Animation duration: ${animationClip.duration.toFixed(2)}s`);
            console.log(`  Loop mode: ${action.loop === THREE.LoopRepeat ? 'Repeat' : action.loop}`);
            console.log(`  Time scale: ${action.getEffectiveTimeScale()}`);
            
            // Verify track durations
            if (animationClip.tracks && animationClip.tracks.length > 0) {
              const trackDurations = animationClip.tracks.map((t, idx) => {
                // Always calculate from times array for accuracy
                let calculated = 0;
                if (t.times && t.times.length > 0) {
                  // Handle both regular arrays and Float32Array
                  const timesArray = Array.from(t.times);
                  calculated = Math.max(...timesArray);
                }
                
                // Also check the duration property
                const durationProp = t.duration || 0;
                
                // Use the calculated value if duration property is 0 or significantly different
                const finalDuration = (durationProp > 0 && Math.abs(durationProp - calculated) < 0.01) 
                  ? durationProp 
                  : calculated;
                
                // Debug first few tracks
                if (idx < 3) {
                  console.log(`  Track ${idx} (${t.name}): duration prop=${durationProp.toFixed(2)}s, calculated=${calculated.toFixed(2)}s, times length=${t.times?.length || 0}`);
                  if (t.times && t.times.length > 0) {
                    const timesArray = Array.from(t.times);
                    console.log(`    First time: ${timesArray[0]?.toFixed(2) || 'N/A'}, Last time: ${timesArray[timesArray.length - 1]?.toFixed(2) || 'N/A'}`);
                  }
                }
                
                return finalDuration;
              });
              const maxTrackDuration = Math.max(...trackDurations);
              const minTrackDuration = Math.min(...trackDurations);
              console.log(`  Track durations: min=${minTrackDuration.toFixed(2)}s, max=${maxTrackDuration.toFixed(2)}s, clip=${animationClip.duration.toFixed(2)}s`);
              if (Math.abs(maxTrackDuration - animationClip.duration) > 0.1) {
                console.warn(`  ⚠️ Some tracks have different durations than the clip!`);
                // Show a sample of track durations
                const sampleDurations = trackDurations.slice(0, 5);
                console.warn(`  Sample track durations: ${sampleDurations.map(d => d.toFixed(2)).join('s, ')}s`);
              }
            }
          } else {
            console.error('Failed to create animation action - animation may not play');
            console.log('Animation clip name:', animationClip.name);
            console.log('Animation tracks:', animationClip.tracks.map(t => t.name));
            mixerRef.current = null;
          }
        } else {
          console.warn('No animation clip available');
          mixerRef.current = null;
        }
      },
      (progress) => {
        if (progress.lengthComputable) {
          console.log('Loading progress:', ((progress.loaded / progress.total) * 100).toFixed(2) + '%');
        }
      },
      (error) => {
        console.error('Error loading FBX in AnalyzedCharacter:', error);
        // Reset state on error
        setMixer(null);
        setFbx(null);
        setSkeleton(null);
        mixerRef.current = null;
        fbxRef.current = null;
        skeletonRef.current = null;
      }
    );
    
    // Cleanup function for when component unmounts or fbxUrl changes
    return () => {
      cleanup();
    };
  }, [fbxUrl, customAnimation]);

  useFrame((state, delta) => {
    if (mixer) {
      mixer.update(delta);
    }
  });

  return (
    <group ref={group}>
      {fbx && <primitive object={fbx} />}
      {showSkeleton && skeleton && <primitive object={skeleton} />}
    </group>
  );
}

// Main App Component
export default function App() {
  const [fbxUrl, setFbxUrl] = useState('https://threejs.org/examples/models/fbx/Samba Dancing.fbx');
  const [boneData, setBoneData] = useState(null);
  const [animationData, setAnimationData] = useState(null);
  const [selectedBone, setSelectedBone] = useState(null);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  
  // Animation fusion state
  const [fusionMode, setFusionMode] = useState(false); // false = single file, true = fusion mode
  const [fbxUrl1, setFbxUrl1] = useState('');
  const [fbxUrl2, setFbxUrl2] = useState('');
  const [fbx1, setFbx1] = useState(null);
  const [fbx2, setFbx2] = useState(null);
  const [fusedAnimation, setFusedAnimation] = useState(null);
  const [fusionDirection, setFusionDirection] = useState('upper1-lower2'); // 'upper1-lower2' or 'upper2-lower1'
  const [loadingFusion, setLoadingFusion] = useState(false);
  const [animation1Bones, setAnimation1Bones] = useState(null);
  const [animation2Bones, setAnimation2Bones] = useState(null);

  // Handle file upload
  const handleFileUpload = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const blob = new Blob([e.target.result], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      setFbxUrl(url);
      setErrorMessage(null);
    };
    reader.readAsArrayBuffer(file);
  };

  // Analyze the FBX file
  const analyzeFBX = () => {
    if (!fbxUrl) return;
    setLoading(true);
    setBoneData(null);
    setAnimationData(null);
    setErrorMessage(null);
    
    const loader = new FBXLoader();
    loader.load(
      fbxUrl, 
      (fbx) => {
      console.log('FBX loaded successfully:', fbx);
      // Extract bone hierarchy
      const bones = [];
      const boneHierarchy = {};
      
      fbx.traverse((child) => {
        if (child.isBone) {
          const boneInfo = {
            name: child.name,
            type: child.type,
            parent: child.parent?.name || 'root',
            position: child.position.toArray(),
            children: []
          };
          bones.push(boneInfo);
          boneHierarchy[child.name] = boneInfo;
        }
      });

      // Build hierarchy tree
      bones.forEach(bone => {
        if (bone.parent !== 'root' && boneHierarchy[bone.parent]) {
          boneHierarchy[bone.parent].children.push(bone.name);
        }
      });

      // Extract animation information
      let animInfo = null;
      if (fbx.animations && fbx.animations.length > 0) {
        const anim = fbx.animations[0];
        const tracksByBone = {};
        
        anim.tracks.forEach(track => {
          const boneName = track.name.split('.')[0];
          const property = track.name.split('.')[1];
          
          if (!tracksByBone[boneName]) {
            tracksByBone[boneName] = {
              boneName,
              tracks: []
            };
          }
          
          tracksByBone[boneName].tracks.push({
            property,
            type: track.ValueTypeName,
            keyframes: track.times.length,
            duration: track.times[track.times.length - 1]
          });
        });

        animInfo = {
          name: anim.name,
          duration: anim.duration,
          totalTracks: anim.tracks.length,
          tracksByBone: Object.values(tracksByBone)
        };
      }

      setBoneData({ bones, hierarchy: boneHierarchy });
      setAnimationData(animInfo);
      setLoading(false);
    }, 
    (progress) => {
      console.log('Loading progress:', (progress.loaded / progress.total * 100).toFixed(2) + '%');
    },
    (error) => {
      console.error('Error loading FBX:', error);
      const errorMsg = error.message || error.toString();
      setErrorMessage(errorMsg);
      alert(`Failed to load FBX file: ${errorMsg}\n\nPossible issues:\n- CORS policy blocking the file\n- Invalid FBX format\n- Network error\n\nTry uploading the file directly instead!`);
      setLoading(false);
    });
  };

  // Categorize bones
  const categorizeBone = (boneName) => {
    const name = boneName.toLowerCase();
    if (name.includes('head') || name.includes('neck')) return 'head';
    if (name.includes('spine') || name.includes('chest')) return 'spine';
    if (name.includes('shoulder') || name.includes('arm') || name.includes('hand') || name.includes('finger') || name.includes('thumb') || name.includes('index') || name.includes('middle') || name.includes('ring') || name.includes('pinky')) return 'upper';
    if (name.includes('hip') || name.includes('leg') || name.includes('foot') || name.includes('toe')) return 'lower';
    return 'other';
  };

  // Check if a bone belongs to upper body (for fusion)
  const isUpperBodyBone = (boneName) => {
    const category = categorizeBone(boneName);
    return category === 'head' || category === 'spine' || category === 'upper';
  };

  // Check if a bone belongs to lower body (for fusion)
  const isLowerBodyBone = (boneName) => {
    return categorizeBone(boneName) === 'lower';
  };

  // Extract bone information from an animation
  const extractBoneInfo = (animation, fbxData) => {
    if (!animation || !animation.tracks) {
      return null;
    }

    const getBoneNameFromTrack = (trackName) => {
      return trackName.split('.')[0];
    };

    // Extract unique bone names from animation tracks
    const boneNames = new Set();
    const boneTracks = {};
    
    animation.tracks.forEach(track => {
      const boneName = getBoneNameFromTrack(track.name);
      boneNames.add(boneName);
      
      if (!boneTracks[boneName]) {
        boneTracks[boneName] = [];
      }
      boneTracks[boneName].push(track.name.split('.')[1]); // property name
    });

    // Categorize bones
    const categorized = {
      head: [],
      spine: [],
      upper: [],
      lower: [],
      other: []
    };

    boneNames.forEach(boneName => {
      const category = categorizeBone(boneName);
      categorized[category].push({
        name: boneName,
        properties: boneTracks[boneName],
        trackCount: boneTracks[boneName].length
      });
    });

    // Also extract bone hierarchy from FBX if available
    const boneHierarchy = {};
    if (fbxData) {
      fbxData.traverse((child) => {
        if (child.isBone) {
          boneHierarchy[child.name] = {
            name: child.name,
            parent: child.parent?.name || null,
            position: child.position.toArray()
          };
        }
      });
    }

    return {
      totalBones: boneNames.size,
      totalTracks: animation.tracks.length,
      duration: animation.duration,
      categorized,
      boneHierarchy,
      allBoneNames: Array.from(boneNames)
    };
  };

  // Repeat a track to match a target duration
  const repeatTrack = (track, targetDuration) => {
    // Calculate source duration from times array if duration property is not available
    let sourceDuration = track.duration || 0;
    if (sourceDuration === 0 && track.times && track.times.length > 0) {
      const timesArray = Array.from(track.times);
      sourceDuration = Math.max(...timesArray);
    }
    
    if (sourceDuration >= targetDuration) {
      return track; // Already long enough
    }
    const repeats = Math.ceil(targetDuration / sourceDuration);
    
    // Get value size (how many values per keyframe)
    // For Three.js tracks: Vector3 = 3, Quaternion = 4, Number = 1
    let valueSize = track.getValueSize ? track.getValueSize() : 1;
    if (track.ValueTypeName) {
      // Try to determine from type name
      if (track.ValueTypeName.includes('vector') || track.ValueTypeName.includes('Vector3')) {
        valueSize = 3;
      } else if (track.ValueTypeName.includes('quaternion') || track.ValueTypeName.includes('Quaternion')) {
        valueSize = 4;
      }
    }
    
    // Calculate actual value size from the data (most reliable method)
    const actualValueSize = track.times.length > 0 ? track.values.length / track.times.length : valueSize;
    const finalValueSize = actualValueSize || valueSize;
    
    const repeatedTimes = [];
    const repeatedValues = [];
    
    // Build arrays of keyframe objects to keep times and values together
    const keyframes = [];
    for (let idx = 0; idx < track.times.length; idx++) {
      const valueStart = idx * finalValueSize;
      const values = [];
      for (let j = 0; j < finalValueSize; j++) {
        values.push(track.values[valueStart + j]);
      }
      keyframes.push({
        time: track.times[idx],
        values: values
      });
    }
    
    // Repeat the keyframes - include ALL keyframes from each cycle
    // For seamless looping, we need to ensure continuity between cycles
    for (let i = 0; i < repeats; i++) {
      const timeOffset = i * sourceDuration;
      
      // Add all keyframes from this cycle, but only if they're within targetDuration
      keyframes.forEach(keyframe => {
        const newTime = keyframe.time + timeOffset;
        // Only add keyframes that are strictly less than targetDuration
        // We'll add the final keyframe at targetDuration separately
        if (newTime < targetDuration - 0.001) {
          repeatedTimes.push(newTime);
          repeatedValues.push(...keyframe.values);
        }
      });
      
      // For seamless looping between cycles (except the last), add the first keyframe at cycle boundary
      // This ensures smooth transition from end of one cycle to start of next
      if (i < repeats - 1 && keyframes.length > 0) {
        const cycleEndTime = (i + 1) * sourceDuration;
        // Only add if it's before targetDuration
        if (cycleEndTime < targetDuration - 0.001) {
          repeatedTimes.push(cycleEndTime);
          // Use the first keyframe's values for seamless transition
          repeatedValues.push(...keyframes[0].values);
        }
      }
    }
    
    // Always add a final keyframe exactly at targetDuration for proper animation end
    // Remove any keyframes that are at or beyond targetDuration (shouldn't happen, but be safe)
    while (repeatedTimes.length > 0 && repeatedTimes[repeatedTimes.length - 1] >= targetDuration - 0.001) {
      repeatedTimes.pop();
      for (let j = 0; j < finalValueSize; j++) {
        repeatedValues.pop();
      }
    }
    
    // Add final keyframe at exact targetDuration
    // Use the last keyframe's values from the original animation for seamless loop
    repeatedTimes.push(targetDuration);
    const lastKeyframe = keyframes[keyframes.length - 1];
    repeatedValues.push(...lastKeyframe.values);
    
    // Use the repeated arrays
    const repeatedTimesFinal = repeatedTimes;
    const repeatedValuesFinal = repeatedValues;
    
    // Validate we have data before creating track
    if (repeatedTimesFinal.length === 0 || repeatedValuesFinal.length === 0) {
      console.error(`Track ${track.name}: No keyframes after repetition, using original track`);
      return track;
    }
    
    // Validate array lengths match
    const expectedValuesLength = repeatedTimesFinal.length * finalValueSize;
    if (repeatedValuesFinal.length !== expectedValuesLength) {
      console.error(`Track ${track.name}: Value count mismatch! Times: ${repeatedTimesFinal.length}, Expected values: ${expectedValuesLength}, Actual values: ${repeatedValuesFinal.length}`);
      return track;
    }
    
    // Convert to Float32Array for Three.js (it expects typed arrays)
    const timesArray = new Float32Array(repeatedTimesFinal);
    const valuesArray = new Float32Array(repeatedValuesFinal);
    
    // Verify the arrays
    if (timesArray.length === 0 || valuesArray.length === 0) {
      console.error(`Track ${track.name}: Empty arrays after conversion, using original track`);
      return track;
    }
    
    const maxTime = repeatedTimesFinal.length > 0 ? Math.max(...repeatedTimesFinal) : 0;
    console.log(`Track ${track.name}: Creating track with ${timesArray.length} keyframes, max time: ${maxTime.toFixed(2)}s, expected duration: ${targetDuration.toFixed(2)}s`);
    console.log(`  First few times: ${repeatedTimesFinal.slice(0, 5).map(t => t.toFixed(2)).join(', ')}...`);
    console.log(`  Last few times: ...${repeatedTimesFinal.slice(-5).map(t => t.toFixed(2)).join(', ')}`);
    
    // Create new track with repeated keyframes using the same constructor
    let repeatedTrack;
    try {
      const TrackType = track.constructor;
      console.log(`  Track type: ${TrackType.name}`);
      console.log(`  Original track times type: ${track.times.constructor.name}, length: ${track.times.length}`);
      console.log(`  Original track values type: ${track.values.constructor.name}, length: ${track.values.length}`);
      
      // Try to create the track - Three.js expects Float32Array for times and values
      repeatedTrack = new TrackType(
        track.name,
        timesArray,  // Float32Array
        valuesArray, // Float32Array
        track.interpolation
      );
      
      // Immediately verify the track has the correct data
      if (!repeatedTrack.times || repeatedTrack.times.length !== timesArray.length) {
        console.error(`Track ${track.name}: Track creation failed - times array not properly set!`);
        console.error(`  Expected length: ${timesArray.length}, Got: ${repeatedTrack.times?.length || 0}`);
        throw new Error('Track times array not properly set');
      }
      
      // Verify the first and last times match what we expect
      const firstTimeFromTrack = repeatedTrack.times[0];
      const lastTimeFromTrack = repeatedTrack.times[repeatedTrack.times.length - 1];
      if (Math.abs(firstTimeFromTrack - timesArray[0]) > 0.001 || 
          Math.abs(lastTimeFromTrack - timesArray[timesArray.length - 1]) > 0.001) {
        console.warn(`Track ${track.name}: Times array values don't match! Expected first: ${timesArray[0]}, got: ${firstTimeFromTrack}, Expected last: ${timesArray[timesArray.length - 1]}, got: ${lastTimeFromTrack}`);
      }
      
      // Verify the track was created with correct data
      // Check what the track actually has
      const createdTimesLength = repeatedTrack.times?.length || 0;
      const createdValuesLength = repeatedTrack.values?.length || 0;
      console.log(`  Created track times type: ${repeatedTrack.times?.constructor.name || 'undefined'}, length: ${createdTimesLength}`);
      console.log(`  Created track values type: ${repeatedTrack.values?.constructor.name || 'undefined'}, length: ${createdValuesLength}`);
      
      // Verify the times array matches what we passed in
      if (createdTimesLength !== timesArray.length) {
        console.error(`Track ${track.name}: Times array length mismatch! Expected ${timesArray.length}, got ${createdTimesLength}`);
      }
      
      // Three.js tracks calculate duration from the maximum time value
      // The duration property is a getter that returns Math.max(...this.times)
      let calculatedDuration = 0;
      if (repeatedTrack.times && repeatedTrack.times.length > 0) {
        // Ensure we can access the times array
        const timesArrayFromTrack = Array.from(repeatedTrack.times);
        calculatedDuration = Math.max(...timesArrayFromTrack);
        console.log(`  Calculated duration from track.times: ${calculatedDuration.toFixed(2)}s (from ${timesArrayFromTrack.length} times)`);
      }
      
      // Try to access duration property (it's a getter in Three.js)
      let durationProperty = 0;
      try {
        durationProperty = repeatedTrack.duration || 0;
      } catch (e) {
        console.warn(`  Could not access track.duration property: ${e.message}`);
      }
      
      const finalDuration = durationProperty > 0 ? durationProperty : (calculatedDuration > 0 ? calculatedDuration : maxTime);
      
      // Verify the track was created correctly
      if (finalDuration === 0 || (durationProperty === 0 && calculatedDuration === 0)) {
        console.error(`Track ${track.name}: Created track has zero duration!`);
        console.error(`  Max time from our array: ${maxTime.toFixed(2)}s`);
        console.error(`  Calculated from track.times: ${calculatedDuration.toFixed(2)}s`);
        console.error(`  Track duration property: ${durationProperty || 'undefined'}`);
        console.error(`  Track times length: ${createdTimesLength}`);
        console.error(`  Track values length: ${createdValuesLength}`);
        console.error(`  Input timesArray length: ${timesArray.length}, first: ${timesArray[0]?.toFixed(2) || 'N/A'}, last: ${timesArray[timesArray.length - 1]?.toFixed(2) || 'N/A'}`);
        
        // If we have valid data but duration is 0, this is a Three.js issue
        if (calculatedDuration > 0 && durationProperty === 0) {
          console.warn(`  ⚠️ Track duration property is 0 but calculated duration is ${calculatedDuration.toFixed(2)}s - using calculated value`);
        } else if (maxTime > 0 && calculatedDuration === 0) {
          console.error(`  ⚠️ CRITICAL: Track times array appears to be empty or invalid despite having ${timesArray.length} input values!`);
        }
      }
      
      if (finalDuration && finalDuration > 0) {
        const durationStr = typeof finalDuration === 'number' ? finalDuration.toFixed(2) : String(finalDuration);
        const sourceDurationStr = typeof sourceDuration === 'number' ? sourceDuration.toFixed(2) : String(sourceDuration);
        console.log(`Track ${track.name}: repeated from ${sourceDurationStr}s to ${durationStr}s (${repeats} cycles, ${repeatedTimesFinal.length} keyframes)`);
        console.log(`  Original: ${track.times.length} keyframes, Repeated: ${repeatedTimesFinal.length} keyframes`);
        if (repeatedTimesFinal.length > 0) {
          const firstTime = repeatedTimesFinal[0] || 0;
          const lastTime = repeatedTimesFinal[repeatedTimesFinal.length - 1] || 0;
          const firstTimeStr = typeof firstTime === 'number' ? firstTime.toFixed(2) : String(firstTime);
          const lastTimeStr = typeof lastTime === 'number' ? lastTime.toFixed(2) : String(lastTime);
          console.log(`  Time range: ${firstTimeStr}s to ${lastTimeStr}s`);
          
          // Safely access duration property
          let durationPropStr = 'undefined';
          try {
            if (repeatedTrack && typeof repeatedTrack.duration === 'number') {
              durationPropStr = repeatedTrack.duration.toFixed(2);
            }
          } catch (e) {
            durationPropStr = 'error: ' + e.message;
          }
          console.log(`  Track duration property: ${durationPropStr}s`);
          
          // Verify we have keyframes at expected intervals
          if (repeats > 1) {
            const expectedCycleTimes = [];
            for (let i = 0; i < repeats; i++) {
              expectedCycleTimes.push(i * sourceDuration);
            }
            console.log(`  Expected cycle starts at: ${expectedCycleTimes.map(t => typeof t === 'number' ? t.toFixed(2) : String(t)).join('s, ')}s`);
            
            // Check if we have keyframes near cycle boundaries
            const cycleBoundaries = expectedCycleTimes.slice(1); // Skip first (0)
            cycleBoundaries.forEach(cycleTime => {
              const nearbyKeyframes = repeatedTimesFinal.filter(t => Math.abs(t - cycleTime) < 0.1);
              if (nearbyKeyframes.length === 0) {
                const cycleTimeStr = typeof cycleTime === 'number' ? cycleTime.toFixed(2) : String(cycleTime);
                console.warn(`  ⚠️ Missing keyframe near cycle boundary at ${cycleTimeStr}s`);
              }
            });
          }
        }
      }
    } catch (error) {
      console.error(`Error creating repeated track for ${track.name}:`, error);
      return track; // Return original track on error
    }
    
    return repeatedTrack;
  };

  // Fuse two animations: combine upper body from one and lower body from another
  const fuseAnimations = (anim1, anim2, direction) => {
    if (!anim1 || !anim2 || !anim1.tracks || !anim2.tracks) {
      console.error('Invalid animations for fusion');
      return null;
    }

    const fusedTracks = [];
    
    // Determine which animation provides upper and which provides lower
    const upperAnim = direction === 'upper1-lower2' ? anim1 : anim2;
    const lowerAnim = direction === 'upper1-lower2' ? anim2 : anim1;

    // Extract bone names from tracks
    const getBoneNameFromTrack = (trackName) => {
      return trackName.split('.')[0];
    };

    // Collect all unique bone names
    const allBoneNames = new Set();
    anim1.tracks.forEach(track => allBoneNames.add(getBoneNameFromTrack(track.name)));
    anim2.tracks.forEach(track => allBoneNames.add(getBoneNameFromTrack(track.name)));

    // Use the longer duration
    const anim1Duration = anim1.duration || 0;
    const anim2Duration = anim2.duration || 0;
    const targetDuration = Math.max(anim1Duration, anim2Duration);
    const shorterDuration = Math.min(anim1Duration, anim2Duration);
    const needsRepeating = targetDuration > shorterDuration && shorterDuration > 0;

    if (needsRepeating) {
      const anim1DurationStr = typeof anim1Duration === 'number' ? anim1Duration.toFixed(2) : String(anim1Duration);
      const anim2DurationStr = typeof anim2Duration === 'number' ? anim2Duration.toFixed(2) : String(anim2Duration);
      const targetDurationStr = typeof targetDuration === 'number' ? targetDuration.toFixed(2) : String(targetDuration);
      console.log(`Animations have different durations: ${anim1DurationStr}s vs ${anim2DurationStr}s`);
      console.log(`Shorter animation will be repeated to match ${targetDurationStr}s`);
    }

    // For each bone, decide which animation to use
    allBoneNames.forEach(boneName => {
      const isUpper = isUpperBodyBone(boneName);
      const sourceAnim = isUpper ? upperAnim : lowerAnim;
      const sourceDuration = sourceAnim.duration || 0;
      
      // Find all tracks for this bone in the source animation
      const boneTracks = sourceAnim.tracks.filter(track => 
        getBoneNameFromTrack(track.name) === boneName
      );
      
      // If this animation is shorter, repeat its tracks
      if (sourceDuration < targetDuration && sourceDuration > 0) {
        const sourceDurationStr = typeof sourceDuration === 'number' ? sourceDuration.toFixed(2) : String(sourceDuration);
        const targetDurationStr = typeof targetDuration === 'number' ? targetDuration.toFixed(2) : String(targetDuration);
        console.log(`Repeating tracks for bone ${boneName} (${sourceDurationStr}s -> ${targetDurationStr}s)`);
        boneTracks.forEach(track => {
          try {
            // Calculate original duration from times array if needed
            let originalDuration = track.duration || 0;
            if (originalDuration === 0 && track.times && track.times.length > 0) {
              const timesArray = Array.from(track.times);
              originalDuration = Math.max(...timesArray);
            }
            
            const repeatedTrack = repeatTrack(track, targetDuration);
            
            // Calculate track duration from times array if needed
            let trackDuration = repeatedTrack.duration || 0;
            if (trackDuration === 0 && repeatedTrack.times && repeatedTrack.times.length > 0) {
              const timesArray = Array.from(repeatedTrack.times);
              trackDuration = Math.max(...timesArray);
            }
            
            const originalDurationStr = typeof originalDuration === 'number' ? originalDuration.toFixed(2) : String(originalDuration);
            const trackDurationStr = typeof trackDuration === 'number' ? trackDuration.toFixed(2) : String(trackDuration);
            const targetDurationStr = typeof targetDuration === 'number' ? targetDuration.toFixed(2) : String(targetDuration);
            console.log(`  Track ${track.name}: ${originalDurationStr}s -> ${trackDurationStr}s (target: ${targetDurationStr}s)`);
            
            if (trackDuration < targetDuration - 0.01) { // Allow small floating point differences
              console.warn(`  ⚠️ Track ${track.name} duration mismatch: expected ${targetDurationStr}s, got ${trackDurationStr}s`);
            }
            fusedTracks.push(repeatedTrack);
          } catch (error) {
            console.error(`Error repeating track ${track.name}:`, error);
            // Fallback: use original track
            fusedTracks.push(track);
          }
        });
      } else {
        // Animation is long enough, use tracks as-is
        const sourceDurationStr = typeof sourceDuration === 'number' ? sourceDuration.toFixed(2) : String(sourceDuration);
        const targetDurationStr = typeof targetDuration === 'number' ? targetDuration.toFixed(2) : String(targetDuration);
        console.log(`Using tracks as-is for bone ${boneName} (duration: ${sourceDurationStr}s, target: ${targetDurationStr}s)`);
        fusedTracks.push(...boneTracks);
      }
    });

    // Create new fused animation clip
    // Note: Three.js will calculate duration from tracks, but we specify targetDuration explicitly
    const fusedClip = new THREE.AnimationClip('FusedAnimation', targetDuration, fusedTracks);
    
    // Verify the actual duration matches our target
    const actualDuration = fusedClip.duration || 0;
    console.log(`Fused animation created: ${fusedTracks.length} tracks`);
    console.log(`  Target duration: ${targetDuration.toFixed(2)}s`);
    console.log(`  Actual duration: ${actualDuration.toFixed(2)}s`);
    if (Math.abs(actualDuration - targetDuration) > 0.01) {
      console.warn(`  ⚠️ Duration mismatch! Expected ${targetDuration.toFixed(2)}s but got ${actualDuration.toFixed(2)}s`);
    }
    console.log(`Upper body from: ${direction === 'upper1-lower2' ? 'Animation 1' : 'Animation 2'}`);
    console.log(`Lower body from: ${direction === 'upper1-lower2' ? 'Animation 2' : 'Animation 1'}`);
    if (needsRepeating && shorterDuration > 0) {
      console.log(`Shorter animation repeated ${(targetDuration / shorterDuration).toFixed(1)}x`);
    }
    
    return fusedClip;
  };

  // Load and fuse two FBX files
  const loadAndFuseAnimations = async () => {
    if (!fbxUrl1 || !fbxUrl2) {
      setErrorMessage('Please provide both animation files');
      return;
    }

    setLoadingFusion(true);
    setErrorMessage(null);
    setFusedAnimation(null);

    try {
      const loader = new FBXLoader();
      
      // Load both files
      const [fbx1Data, fbx2Data] = await Promise.all([
        new Promise((resolve, reject) => {
          loader.load(fbxUrl1, resolve, undefined, reject);
        }),
        new Promise((resolve, reject) => {
          loader.load(fbxUrl2, resolve, undefined, reject);
        })
      ]);

      setFbx1(fbx1Data);
      setFbx2(fbx2Data);

      // Check if both have animations
      if (!fbx1Data.animations || fbx1Data.animations.length === 0) {
        throw new Error('First file has no animations');
      }
      if (!fbx2Data.animations || fbx2Data.animations.length === 0) {
        throw new Error('Second file has no animations');
      }

      // Fuse the animations
      const anim1 = fbx1Data.animations[0];
      const anim2 = fbx2Data.animations[0];
      
      // Extract bone information for both animations
      const bones1 = extractBoneInfo(anim1, fbx1Data);
      const bones2 = extractBoneInfo(anim2, fbx2Data);
      setAnimation1Bones(bones1);
      setAnimation2Bones(bones2);
      
      const fused = fuseAnimations(anim1, anim2, fusionDirection);

      if (fused) {
        setFusedAnimation(fused);
        // Use the first FBX's mesh structure for display
        setFbxUrl(fbxUrl1);
        console.log('Animations fused successfully');
      } else {
        throw new Error('Failed to fuse animations');
      }
    } catch (error) {
      console.error('Error fusing animations:', error);
      setErrorMessage(`Failed to fuse animations: ${error.message}`);
    } finally {
      setLoadingFusion(false);
    }
  };

  const getCategoryColor = (category) => {
    switch(category) {
      case 'head': return '#E91E63';
      case 'spine': return '#9C27B0';
      case 'upper': return '#2196F3';
      case 'lower': return '#4CAF50';
      default: return '#757575';
    }
  };

  const getCategoryLabel = (category) => {
    switch(category) {
      case 'head': return '🧠 Head/Neck';
      case 'spine': return '🦴 Spine/Torso';
      case 'upper': return '💪 Upper Body';
      case 'lower': return '🦵 Lower Body';
      default: return '❓ Other';
    }
  };

  // Group bones by category
  const groupedBones = boneData ? boneData.bones.reduce((acc, bone) => {
    const category = categorizeBone(bone.name);
    if (!acc[category]) acc[category] = [];
    acc[category].push(bone);
    return acc;
  }, {}) : {};

  return (
    <div style={{ width: '100vw', height: '100vh', background: '#0a0a0a', display: 'flex' }}>
      
      {/* Left Panel - Controls */}
      <div style={{
        width: '400px',
        background: '#1a1a1a',
        padding: '20px',
        overflowY: 'auto',
        borderRight: '2px solid #333'
      }}>
        <h2 style={{ margin: '0 0 20px 0', color: '#64B5F6', fontSize: '24px' }}>
          🔬 Mixamo File Analyzer
        </h2>

        {/* Mode Toggle */}
        <div style={{
          background: '#0a0a0a',
          padding: '15px',
          borderRadius: '8px',
          marginBottom: '20px',
          border: '1px solid #333'
        }}>
          <label style={{ 
            display: 'flex', 
            alignItems: 'center', 
            cursor: 'pointer',
            color: '#aaa',
            fontSize: '13px'
          }}>
            <input
              type="checkbox"
              checked={fusionMode}
              onChange={(e) => {
                setFusionMode(e.target.checked);
                if (!e.target.checked) {
                  setFusedAnimation(null);
                  setFbx1(null);
                  setFbx2(null);
                  setAnimation1Bones(null);
                  setAnimation2Bones(null);
                }
              }}
              style={{ marginRight: '8px' }}
            />
            🎭 Animation Fusion Mode
          </label>
        </div>

        {/* File Input - Single or Fusion Mode */}
        {!fusionMode ? (
          <div style={{ marginBottom: '20px' }}>
            <label style={{ 
              display: 'block', 
              marginBottom: '8px', 
              fontSize: '13px',
              color: '#aaa'
            }}>
              FBX File URL
            </label>
            <input
              type="text"
              value={fbxUrl}
              onChange={(e) => setFbxUrl(e.target.value)}
              placeholder="Enter FBX URL"
              style={{
                width: '100%',
                padding: '10px',
                background: '#0a0a0a',
                border: '1px solid #333',
                borderRadius: '5px',
                color: 'white',
                fontSize: '12px',
                boxSizing: 'border-box',
                marginBottom: '10px'
              }}
            />
            
            <div style={{ 
              textAlign: 'center', 
              color: '#666', 
              fontSize: '12px',
              margin: '10px 0'
            }}>
              — OR —
            </div>

            <label style={{
              display: 'block',
              padding: '12px',
              background: '#2a2a2a',
              border: '2px dashed #444',
              borderRadius: '5px',
              textAlign: 'center',
              cursor: 'pointer',
              fontSize: '13px',
              color: '#aaa',
              marginBottom: '10px'
            }}>
              📁 Upload FBX File
              <input
                type="file"
                accept=".fbx"
                onChange={handleFileUpload}
                style={{ display: 'none' }}
              />
            </label>

            <button
              onClick={analyzeFBX}
              disabled={loading}
              style={{
                width: '100%',
                padding: '12px',
                background: loading ? '#555' : '#2196F3',
                color: 'white',
                border: 'none',
                borderRadius: '5px',
                cursor: loading ? 'not-allowed' : 'pointer',
                fontSize: '14px',
                fontWeight: 'bold'
              }}
            >
              {loading ? '⏳ Analyzing...' : '🔍 Analyze FBX'}
            </button>
          </div>
        ) : (
          <div style={{ marginBottom: '20px' }}>
            <h3 style={{ color: '#FF9800', fontSize: '16px', marginBottom: '15px' }}>
              🎭 Animation Fusion
            </h3>
            
            {/* Animation 1 */}
            <div style={{ marginBottom: '15px' }}>
              <label style={{ 
                display: 'block', 
                marginBottom: '8px', 
                fontSize: '13px',
                color: '#aaa'
              }}>
                Animation 1 (Upper Body)
              </label>
              <input
                type="text"
                value={fbxUrl1}
                onChange={(e) => setFbxUrl1(e.target.value)}
                placeholder="Enter FBX URL or upload file"
                style={{
                  width: '100%',
                  padding: '10px',
                  background: '#0a0a0a',
                  border: '1px solid #333',
                  borderRadius: '5px',
                  color: 'white',
                  fontSize: '12px',
                  boxSizing: 'border-box',
                  marginBottom: '10px'
                }}
              />
              <label style={{
                display: 'block',
                padding: '8px',
                background: '#2a2a2a',
                border: '1px solid #444',
                borderRadius: '5px',
                textAlign: 'center',
                cursor: 'pointer',
                fontSize: '11px',
                color: '#aaa'
              }}>
                📁 Upload File 1
                <input
                  type="file"
                  accept=".fbx"
                  onChange={(e) => {
                    const file = e.target.files[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onload = (ev) => {
                        const blob = new Blob([ev.target.result], { type: 'application/octet-stream' });
                        const url = URL.createObjectURL(blob);
                        setFbxUrl1(url);
                      };
                      reader.readAsArrayBuffer(file);
                    }
                  }}
                  style={{ display: 'none' }}
                />
              </label>
            </div>

            {/* Animation 2 */}
            <div style={{ marginBottom: '15px' }}>
              <label style={{ 
                display: 'block', 
                marginBottom: '8px', 
                fontSize: '13px',
                color: '#aaa'
              }}>
                Animation 2 (Lower Body)
              </label>
              <input
                type="text"
                value={fbxUrl2}
                onChange={(e) => setFbxUrl2(e.target.value)}
                placeholder="Enter FBX URL or upload file"
                style={{
                  width: '100%',
                  padding: '10px',
                  background: '#0a0a0a',
                  border: '1px solid #333',
                  borderRadius: '5px',
                  color: 'white',
                  fontSize: '12px',
                  boxSizing: 'border-box',
                  marginBottom: '10px'
                }}
              />
              <label style={{
                display: 'block',
                padding: '8px',
                background: '#2a2a2a',
                border: '1px solid #444',
                borderRadius: '5px',
                textAlign: 'center',
                cursor: 'pointer',
                fontSize: '11px',
                color: '#aaa'
              }}>
                📁 Upload File 2
                <input
                  type="file"
                  accept=".fbx"
                  onChange={(e) => {
                    const file = e.target.files[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onload = (ev) => {
                        const blob = new Blob([ev.target.result], { type: 'application/octet-stream' });
                        const url = URL.createObjectURL(blob);
                        setFbxUrl2(url);
                      };
                      reader.readAsArrayBuffer(file);
                    }
                  }}
                  style={{ display: 'none' }}
                />
              </label>
            </div>

            {/* Fusion Direction */}
            <div style={{ marginBottom: '15px' }}>
              <label style={{ 
                display: 'block', 
                marginBottom: '8px', 
                fontSize: '13px',
                color: '#aaa'
              }}>
                Fusion Direction
              </label>
              <select
                value={fusionDirection}
                onChange={(e) => setFusionDirection(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px',
                  background: '#0a0a0a',
                  border: '1px solid #333',
                  borderRadius: '5px',
                  color: 'white',
                  fontSize: '12px',
                  boxSizing: 'border-box'
                }}
              >
                <option value="upper1-lower2">Upper: File 1, Lower: File 2</option>
                <option value="upper2-lower1">Upper: File 2, Lower: File 1</option>
              </select>
            </div>

            <button
              onClick={loadAndFuseAnimations}
              disabled={loadingFusion || !fbxUrl1 || !fbxUrl2}
              style={{
                width: '100%',
                padding: '12px',
                background: (loadingFusion || !fbxUrl1 || !fbxUrl2) ? '#555' : '#FF9800',
                color: 'white',
                border: 'none',
                borderRadius: '5px',
                cursor: (loadingFusion || !fbxUrl1 || !fbxUrl2) ? 'not-allowed' : 'pointer',
                fontSize: '14px',
                fontWeight: 'bold'
              }}
            >
              {loadingFusion ? '⏳ Fusing Animations...' : '🔀 Fuse Animations'}
            </button>

            {fusedAnimation && (
              <div style={{
                marginTop: '10px',
                padding: '10px',
                background: 'rgba(76, 175, 80, 0.2)',
                border: '1px solid #4CAF50',
                borderRadius: '5px',
                fontSize: '11px',
                color: '#81C784'
              }}>
                ✅ Animations fused successfully!
              </div>
            )}

            {/* Bone Information for Each Animation */}
            {(animation1Bones || animation2Bones) && (
              <div style={{
                marginTop: '20px',
                background: '#0a0a0a',
                padding: '15px',
                borderRadius: '8px',
                border: '1px solid #333'
              }}>
                <h3 style={{ margin: '0 0 15px 0', color: '#64B5F6', fontSize: '16px' }}>
                  🦴 Animation Bone Components
                </h3>

                {/* Animation 1 Bones */}
                {animation1Bones && (
                  <div style={{ marginBottom: '20px' }}>
                    <h4 style={{ 
                      margin: '0 0 10px 0', 
                      color: '#2196F3', 
                      fontSize: '14px',
                      borderBottom: '1px solid #2196F3',
                      paddingBottom: '5px'
                    }}>
                      Animation 1 ({animation1Bones.totalBones} bones, {animation1Bones.totalTracks} tracks)
                    </h4>
                    <div style={{ fontSize: '11px', color: '#aaa', marginBottom: '10px' }}>
                      Duration: {animation1Bones.duration.toFixed(2)}s
                    </div>
                    
                    {Object.entries(animation1Bones.categorized).map(([category, bones]) => {
                      if (bones.length === 0) return null;
                      const colors = {
                        head: '#E91E63',
                        spine: '#9C27B0',
                        upper: '#2196F3',
                        lower: '#4CAF50',
                        other: '#757575'
                      };
                      const labels = {
                        head: '🧠 Head/Neck',
                        spine: '🦴 Spine/Torso',
                        upper: '💪 Upper Body',
                        lower: '🦵 Lower Body',
                        other: '❓ Other'
                      };
                      return (
                        <div key={category} style={{ marginBottom: '10px' }}>
                          <div style={{ 
                            color: colors[category], 
                            fontSize: '12px', 
                            fontWeight: 'bold',
                            marginBottom: '5px'
                          }}>
                            {labels[category]} ({bones.length})
                          </div>
                          <div style={{ 
                            paddingLeft: '10px',
                            maxHeight: '100px',
                            overflowY: 'auto',
                            fontSize: '10px',
                            color: '#ccc',
                            fontFamily: 'monospace'
                          }}>
                            {bones.map((bone, i) => (
                              <div key={i} style={{ marginBottom: '3px' }}>
                                {bone.name} ({bone.trackCount} props)
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Animation 2 Bones */}
                {animation2Bones && (
                  <div style={{ 
                    marginTop: '15px',
                    paddingTop: '15px',
                    borderTop: '1px solid #333'
                  }}>
                    <h4 style={{ 
                      margin: '0 0 10px 0', 
                      color: '#FF9800', 
                      fontSize: '14px',
                      borderBottom: '1px solid #FF9800',
                      paddingBottom: '5px'
                    }}>
                      Animation 2 ({animation2Bones.totalBones} bones, {animation2Bones.totalTracks} tracks)
                    </h4>
                    <div style={{ fontSize: '11px', color: '#aaa', marginBottom: '10px' }}>
                      Duration: {animation2Bones.duration.toFixed(2)}s
                    </div>
                    
                    {Object.entries(animation2Bones.categorized).map(([category, bones]) => {
                      if (bones.length === 0) return null;
                      const colors = {
                        head: '#E91E63',
                        spine: '#9C27B0',
                        upper: '#2196F3',
                        lower: '#4CAF50',
                        other: '#757575'
                      };
                      const labels = {
                        head: '🧠 Head/Neck',
                        spine: '🦴 Spine/Torso',
                        upper: '💪 Upper Body',
                        lower: '🦵 Lower Body',
                        other: '❓ Other'
                      };
                      return (
                        <div key={category} style={{ marginBottom: '10px' }}>
                          <div style={{ 
                            color: colors[category], 
                            fontSize: '12px', 
                            fontWeight: 'bold',
                            marginBottom: '5px'
                          }}>
                            {labels[category]} ({bones.length})
                          </div>
                          <div style={{ 
                            paddingLeft: '10px',
                            maxHeight: '100px',
                            overflowY: 'auto',
                            fontSize: '10px',
                            color: '#ccc',
                            fontFamily: 'monospace'
                          }}>
                            {bones.map((bone, i) => (
                              <div key={i} style={{ marginBottom: '3px' }}>
                                {bone.name} ({bone.trackCount} props)
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Fusion Summary */}
                {animation1Bones && animation2Bones && (
                  <div style={{
                    marginTop: '15px',
                    paddingTop: '15px',
                    borderTop: '1px solid #333',
                    fontSize: '11px',
                    color: '#aaa'
                  }}>
                    <div style={{ marginBottom: '5px', color: '#FF9800', fontWeight: 'bold' }}>
                      Fusion Summary:
                    </div>
                    <div>
                      Upper body bones: {fusionDirection === 'upper1-lower2' 
                        ? `${animation1Bones.categorized.upper.length + animation1Bones.categorized.head.length + animation1Bones.categorized.spine.length} from Animation 1`
                        : `${animation2Bones.categorized.upper.length + animation2Bones.categorized.head.length + animation2Bones.categorized.spine.length} from Animation 2`}
                    </div>
                    <div>
                      Lower body bones: {fusionDirection === 'upper1-lower2' 
                        ? `${animation2Bones.categorized.lower.length} from Animation 2`
                        : `${animation1Bones.categorized.lower.length} from Animation 1`}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Error Message - shown for both modes */}
        {errorMessage && (
          <div style={{
            marginTop: '10px',
            padding: '10px',
            background: 'rgba(244, 67, 54, 0.2)',
            border: '1px solid #f44336',
            borderRadius: '5px',
            fontSize: '11px',
            color: '#ff6b6b',
            marginBottom: '20px'
          }}>
            <strong>❌ Error:</strong> {errorMessage}
          </div>
        )}

        {/* Visualization Options */}
        <div style={{
          background: '#0a0a0a',
          padding: '15px',
          borderRadius: '8px',
          marginBottom: '20px',
          border: '1px solid #333'
        }}>
          <label style={{ 
            display: 'flex', 
            alignItems: 'center', 
            cursor: 'pointer',
            color: '#aaa',
            fontSize: '13px'
          }}>
            <input
              type="checkbox"
              checked={showSkeleton}
              onChange={(e) => setShowSkeleton(e.target.checked)}
              style={{ marginRight: '8px' }}
            />
            Show Skeleton Overlay
          </label>
        </div>

        {/* Animation Info */}
        {animationData && (
          <div style={{
            background: '#0a0a0a',
            padding: '15px',
            borderRadius: '8px',
            marginBottom: '20px',
            border: '1px solid #4CAF50'
          }}>
            <h3 style={{ margin: '0 0 10px 0', color: '#4CAF50', fontSize: '16px' }}>
              🎬 Animation Data
            </h3>
            <div style={{ fontSize: '12px', color: '#aaa', lineHeight: '1.8' }}>
              <div><strong>Name:</strong> {animationData.name}</div>
              <div><strong>Duration:</strong> {animationData.duration.toFixed(2)}s</div>
              <div><strong>Total Tracks:</strong> {animationData.totalTracks}</div>
              <div><strong>Animated Bones:</strong> {animationData.tracksByBone.length}</div>
            </div>
          </div>
        )}

        {/* Bone Hierarchy */}
        {boneData && (
          <div style={{
            background: '#0a0a0a',
            padding: '15px',
            borderRadius: '8px',
            border: '1px solid #333'
          }}>
            <h3 style={{ margin: '0 0 15px 0', color: '#64B5F6', fontSize: '16px' }}>
              🦴 Bone Structure ({boneData.bones.length} bones)
            </h3>

            {Object.entries(groupedBones).map(([category, bones]) => (
              <div key={category} style={{ marginBottom: '20px' }}>
                <h4 style={{ 
                  margin: '0 0 10px 0', 
                  color: getCategoryColor(category),
                  fontSize: '14px',
                  borderBottom: `2px solid ${getCategoryColor(category)}`,
                  paddingBottom: '5px'
                }}>
                  {getCategoryLabel(category)} ({bones.length})
                </h4>
                <div style={{ paddingLeft: '10px' }}>
                  {bones.map((bone, i) => (
                    <div
                      key={i}
                      onClick={() => setSelectedBone(bone)}
                      style={{
                        padding: '8px',
                        marginBottom: '5px',
                        background: selectedBone?.name === bone.name ? getCategoryColor(category) + '40' : '#1a1a1a',
                        border: `1px solid ${selectedBone?.name === bone.name ? getCategoryColor(category) : '#2a2a2a'}`,
                        borderRadius: '4px',
                        cursor: 'pointer',
                        fontSize: '11px',
                        color: '#ccc',
                        fontFamily: 'monospace',
                        transition: 'all 0.2s'
                      }}
                    >
                      <div style={{ color: getCategoryColor(category), fontWeight: 'bold' }}>
                        {bone.name}
                      </div>
                      <div style={{ color: '#666', fontSize: '10px' }}>
                        Parent: {bone.parent}
                      </div>
                      {bone.children.length > 0 && (
                        <div style={{ color: '#666', fontSize: '10px' }}>
                          Children: {bone.children.join(', ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Selected Bone Details */}
        {selectedBone && animationData && (
          <div style={{
            background: '#0a0a0a',
            padding: '15px',
            borderRadius: '8px',
            marginTop: '20px',
            border: '1px solid #FF9800'
          }}>
            <h3 style={{ margin: '0 0 10px 0', color: '#FF9800', fontSize: '16px' }}>
              📊 Animation Tracks for {selectedBone.name}
            </h3>
            {animationData.tracksByBone.find(t => t.boneName === selectedBone.name) ? (
              <div style={{ fontSize: '11px', color: '#aaa' }}>
                {animationData.tracksByBone
                  .find(t => t.boneName === selectedBone.name)
                  .tracks.map((track, i) => (
                    <div key={i} style={{ 
                      padding: '8px',
                      background: '#1a1a1a',
                      marginBottom: '5px',
                      borderRadius: '4px',
                      fontFamily: 'monospace'
                    }}>
                      <div><strong style={{ color: '#FF9800' }}>{track.property}</strong></div>
                      <div>Type: {track.type}</div>
                      <div>Keyframes: {track.keyframes}</div>
                    </div>
                  ))}
              </div>
            ) : (
              <div style={{ color: '#666', fontSize: '12px' }}>
                No animation tracks for this bone
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Panel - 3D View */}
      <div style={{ flex: 1, position: 'relative' }}>
        <Canvas camera={{ position: [0, 2, 5], fov: 50 }}>
          <ambientLight intensity={0.6} />
          <directionalLight position={[5, 5, 5]} intensity={1} />
          <pointLight position={[-5, 5, -5]} intensity={0.4} />
          
          <React.Suspense fallback={null}>
            <AnalyzedCharacter 
              fbxUrl={fusionMode && fusedAnimation ? fbxUrl1 : fbxUrl}
              highlightedBones={selectedBone ? [selectedBone.name] : []}
              showSkeleton={showSkeleton}
              customAnimation={fusedAnimation}
            />
            <Environment preset="city" />
          </React.Suspense>
          
          <OrbitControls 
            enablePan={false}
            minDistance={2}
            maxDistance={10}
          />
          
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
            <planeGeometry args={[20, 20]} />
            <meshStandardMaterial color="#0a0a0a" />
          </mesh>
          <gridHelper args={[20, 20, '#333', '#1a1a1a']} />
        </Canvas>

        <div style={{
          position: 'absolute',
          bottom: '20px',
          right: '20px',
          background: 'rgba(0,0,0,0.8)',
          padding: '15px',
          borderRadius: '8px',
          fontSize: '12px',
          color: '#aaa'
        }}>
          🖱️ Drag to rotate • Scroll to zoom
        </div>
      </div>
    </div>
  );
}
